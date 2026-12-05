import { buildBioStandaloneHtml, hasBioContent, sanitizeSafeUrl } from '../src/lib/linkBio'
import type { LinkBioData } from '../src/lib/linkBio'
import { DEFAULT_BUSINESS_CARD } from '../src/lib/businessCard'
import type { BusinessCardData } from '../src/lib/businessCard'
import { buildCardStandaloneHtml, buildCardVcardString } from '../src/lib/businessCardHtml'
import {
  canPublishNewWork,
  canWriteWithSession,
  formatPassCodeFromBytes,
  isCodeExpired,
  normalizeAccessCode,
} from '../src/lib/access'
import type { AccessCodeRecord, AccessSession, PassTier, PublishedWorkItem, WorkRef, WorkType } from '../src/lib/access'

interface KvListResult {
  keys: { name: string }[]
  list_complete: boolean
  cursor?: string
}

interface KvNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
  list(options?: { prefix?: string; cursor?: string; limit?: number }): Promise<KvListResult>
}

interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>
}

export interface Env {
  ASSETS: AssetsFetcherLike
  BIO_KV?: KvNamespaceLike
  ADMIN_KEY?: string
  SESSION_SECRET?: string
}

interface StoredBioWork {
  type: 'bio'
  slug: string
  bio: LinkBioData
  ownerCodeId: string
  ownerLabel?: string
  updatedAt: number
}

interface StoredCardWork {
  type: 'card'
  slug: string
  card: BusinessCardData
  ownerCodeId: string
  ownerLabel?: string
  updatedAt: number
}

type StoredWork = StoredBioWork | StoredCardWork

interface CookiePayload {
  role: 'admin' | 'user'
  code?: string
  exp: number
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const MAX_PAYLOAD_BYTES = 512 * 1024
const RESERVED_SLUGS = new Set([
  'api',
  'admin',
  'u',
  'c',
  'login',
  'dashboard',
  'assets',
  'sw',
  'bio',
  'card',
  'qr',
  'static',
])
const SESSION_COOKIE = 'quadra_session'
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

function json(data: unknown, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  })
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)
  const bin = atob(padded)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

function getSigningSecret(env: Env): string {
  return env.SESSION_SECRET || env.ADMIN_KEY || ''
}

async function signSessionCookie(payload: CookiePayload, secret: string): Promise<string> {
  const dataBytes = new TextEncoder().encode(JSON.stringify(payload))
  const dataB64 = toBase64Url(dataBytes)
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(dataB64))
  return `${dataB64}.${toBase64Url(new Uint8Array(sig))}`
}

async function verifySessionCookie(cookieValue: string, secret: string): Promise<CookiePayload | null> {
  const dot = cookieValue.indexOf('.')
  if (dot <= 0) return null
  const dataB64 = cookieValue.slice(0, dot)
  const sigB64 = cookieValue.slice(dot + 1)
  if (!dataB64 || !sigB64) return null

  try {
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify'],
    )
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      fromBase64Url(sigB64) as unknown as BufferSource,
      new TextEncoder().encode(dataB64),
    )
    if (!ok) return null
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(dataB64))) as CookiePayload
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) return null
    if (parsed.role !== 'admin' && parsed.role !== 'user') return null
    return parsed
  } catch {
    return null
  }
}

function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) {
      out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim()
    }
  }
  return out
}

function buildCookieHeader(value: string, maxAgeSeconds: number, isHttps: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ]
  if (isHttps) parts.push('Secure')
  return parts.join('; ')
}

function normalizeCodeRecord(raw: AccessCodeRecord & { maxPages?: number; ownedSlugs?: string[] }): AccessCodeRecord {
  const ownedWorks: WorkRef[] = Array.isArray(raw.ownedWorks)
    ? raw.ownedWorks
    : Array.isArray(raw.ownedSlugs)
      ? raw.ownedSlugs.map((slug) => ({ type: 'bio', slug }))
      : []
  const quota = typeof raw.quota === 'number' ? raw.quota : typeof raw.maxPages === 'number' ? raw.maxPages : 2
  return {
    ...raw,
    codeId: raw.codeId || raw.code,
    quota,
    ownedWorks,
  }
}

async function resolveSession(
  request: Request,
  env: Env,
): Promise<{ session: AccessSession; codeRecord: AccessCodeRecord | null }> {
  const authEnabled = Boolean(env.ADMIN_KEY || env.BIO_KV)
  const freeSession: AccessSession = {
    authEnabled,
    authenticated: false,
    tier: 'free',
    quota: 0,
    usedWorks: 0,
    ownedWorks: [],
    expiresAt: null,
    isExpired: false,
  }

  const secret = getSigningSecret(env)
  if (!secret) return { session: freeSession, codeRecord: null }

  const cookies = parseCookies(request.headers.get('cookie'))
  const rawToken = cookies[SESSION_COOKIE]
  if (!rawToken) return { session: freeSession, codeRecord: null }

  const payload = await verifySessionCookie(rawToken, secret)
  if (!payload) return { session: freeSession, codeRecord: null }

  if (payload.role === 'admin') {
    return {
      session: {
        authEnabled,
        authenticated: true,
        tier: 'admin',
        label: 'Admin',
        codeId: 'admin',
        quota: 999,
        usedWorks: 0,
        ownedWorks: [],
        expiresAt: null,
        isExpired: false,
      },
      codeRecord: null,
    }
  }

  if (payload.role === 'user' && payload.code && env.BIO_KV) {
    const raw = await env.BIO_KV.get(`access:code:${payload.code}`)
    if (!raw) return { session: freeSession, codeRecord: null }
    const record = normalizeCodeRecord(JSON.parse(raw) as AccessCodeRecord)
    if (!record.active) {
      // Revoked pass immediately loses access
      return { session: freeSession, codeRecord: null }
    }
    const expired = isCodeExpired(record)
    return {
      session: {
        authEnabled,
        authenticated: true,
        tier: record.tier,
        label: record.label,
        codeId: record.codeId,
        quota: record.quota,
        usedWorks: record.ownedWorks.length,
        ownedWorks: record.ownedWorks,
        expiresAt: record.expiresAt,
        isExpired: expired,
      },
      codeRecord: record,
    }
  }

  return { session: freeSession, codeRecord: null }
}

export function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

export function isValidSlug(slug: string): boolean {
  return SLUG_RE.test(slug) && !RESERVED_SLUGS.has(slug)
}

function sanitizeBioInput(raw: unknown): LinkBioData | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Partial<LinkBioData>
  if (!Array.isArray(obj.links)) return null

  const cleanLinks = obj.links.slice(0, 50).map((l, idx) => ({
    id: typeof l?.id === 'string' ? l.id.slice(0, 40) : `link-${idx + 1}`,
    title: typeof l?.title === 'string' ? l.title.slice(0, 120) : '',
    url: typeof l?.url === 'string' ? sanitizeSafeUrl(l.url) : '',
    subtitle: typeof l?.subtitle === 'string' ? l.subtitle.slice(0, 160) : '',
    icon: l?.icon ?? 'link',
    featured: Boolean(l?.featured),
    enabled: l?.enabled !== false,
  }))

  const clean: LinkBioData = {
    displayName: typeof obj.displayName === 'string' ? obj.displayName.slice(0, 80) : '',
    handle: typeof obj.handle === 'string' ? obj.handle.slice(0, 50) : '',
    headline: typeof obj.headline === 'string' ? obj.headline.slice(0, 120) : '',
    bio: typeof obj.bio === 'string' ? obj.bio.slice(0, 400) : '',
    avatarMode:
      obj.avatarMode === 'emoji' || obj.avatarMode === 'url' || obj.avatarMode === 'upload' || obj.avatarMode === 'initials'
        ? obj.avatarMode
        : 'initials',
    avatarEmoji: typeof obj.avatarEmoji === 'string' ? obj.avatarEmoji.slice(0, 16) : '✨',
    avatarUrl: typeof obj.avatarUrl === 'string' ? sanitizeSafeUrl(obj.avatarUrl) : '',
    avatarUpload:
      typeof obj.avatarUpload === 'string' && obj.avatarUpload.startsWith('data:image/') ? obj.avatarUpload : null,
    theme: obj.theme ?? 'indigo',
    accentColor: typeof obj.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor) ? obj.accentColor : '#3b33f5',
    buttonStyle: obj.buttonStyle === 'rounded' || obj.buttonStyle === 'sharp' ? obj.buttonStyle : 'pill',
    links: cleanLinks,
    socials: obj.socials && typeof obj.socials === 'object' ? obj.socials : {},
    showSaveContact: Boolean(obj.showSaveContact),
    contactEmail: typeof obj.contactEmail === 'string' ? obj.contactEmail.slice(0, 120) : '',
    contactPhone: typeof obj.contactPhone === 'string' ? obj.contactPhone.slice(0, 40) : '',
    contactOrg: typeof obj.contactOrg === 'string' ? obj.contactOrg.slice(0, 100) : '',
    customHostedUrl: '',
    hideBranding: Boolean(obj.hideBranding),
  }

  return hasBioContent(clean) ? clean : null
}

function sanitizeCardInput(raw: unknown): BusinessCardData | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Partial<BusinessCardData>
  const clean: BusinessCardData = {
    ...DEFAULT_BUSINESS_CARD,
    fullName: typeof obj.fullName === 'string' ? obj.fullName.slice(0, 80) : '',
    jobTitle: typeof obj.jobTitle === 'string' ? obj.jobTitle.slice(0, 80) : '',
    company: typeof obj.company === 'string' ? obj.company.slice(0, 80) : '',
    tagline: typeof obj.tagline === 'string' ? obj.tagline.slice(0, 140) : '',
    email: typeof obj.email === 'string' ? obj.email.slice(0, 120) : '',
    phone: typeof obj.phone === 'string' ? obj.phone.slice(0, 40) : '',
    website: typeof obj.website === 'string' ? obj.website.slice(0, 160) : '',
    location: typeof obj.location === 'string' ? obj.location.slice(0, 100) : '',
    logo: typeof obj.logo === 'string' && obj.logo.startsWith('data:image/') ? obj.logo : null,
    template: obj.template ?? 'minimal',
    orientation: obj.orientation === 'vertical' ? 'vertical' : 'horizontal',
    accentColor: typeof obj.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor) ? obj.accentColor : '#3b33f5',
    accentColor2: typeof obj.accentColor2 === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.accentColor2) ? obj.accentColor2 : '#635bff',
    bgColor: typeof obj.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.bgColor) ? obj.bgColor : '#ffffff',
    textColor: typeof obj.textColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(obj.textColor) ? obj.textColor : '#111426',
    roundedCorners: obj.roundedCorners !== false,
    showQrOnFront: obj.showQrOnFront !== false,
    showQrOnBack: obj.showQrOnBack !== false,
    qrMode:
      obj.qrMode === 'linkbio' || obj.qrMode === 'url' || obj.qrMode === 'hosted' ? obj.qrMode : 'vcard',
    customQrUrl: typeof obj.customQrUrl === 'string' ? obj.customQrUrl.slice(0, 240) : '',
    backHeadline: typeof obj.backHeadline === 'string' ? obj.backHeadline.slice(0, 80) : 'Scan to connect',
    backSubtext: typeof obj.backSubtext === 'string' ? obj.backSubtext.slice(0, 100) : '',
  }
  if (!clean.fullName.trim() && !clean.company.trim()) return null
  return clean
}

function notFoundHtml(prefix: 'u' | 'c', slug: string): string {
  const safeSlug = slug.replace(/[^a-z0-9-]/gi, '')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Page not found · Quadra</title>
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; font-family: system-ui, sans-serif; background: #eef0f8; color: #111426; padding: 24px; text-align: center; }
    .card { max-width: 420px; background: #fff; border: 1px solid #d5d9ec; border-radius: 16px; padding: 28px; }
    a { display: inline-block; margin-top: 16px; background: #3b33f5; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 9999px; font-weight: 600; font-size: 14px; }
  </style>
</head>
<body>
  <div class="card">
    <h1>/${prefix}/${safeSlug} is available</h1>
    <p>No page is published at this address yet.</p>
    <a href="/">Design yours in Quadra</a>
  </div>
</body>
</html>`
}

async function listByPrefix<T>(kv: KvNamespaceLike, prefix: string): Promise<{ key: string; value: T }[]> {
  const items: { key: string; value: T }[] = []
  let cursor: string | undefined
  do {
    const res = await kv.list({ prefix, cursor, limit: 100 })
    const values = await Promise.all(res.keys.map((k) => kv.get(k.name)))
    for (let i = 0; i < res.keys.length; i++) {
      const raw = values[i]
      if (!raw) continue
      try {
        items.push({ key: res.keys[i].name, value: JSON.parse(raw) as T })
      } catch {
        // skip malformed
      }
    }
    cursor = res.list_complete ? undefined : res.cursor
  } while (cursor)
  return items
}

function toPublishedWorkItem(key: string, raw: StoredWork | (StoredBioWork & { bio: LinkBioData }), origin: string): PublishedWorkItem | null {
  if (key.startsWith('bio:')) {
    const slug = key.slice(4)
    const w = raw as StoredBioWork
    const title = w.bio?.displayName?.trim() || w.bio?.handle?.trim() || `/u/${slug}`
    return {
      type: 'bio',
      slug,
      title,
      url: `${origin}/u/${slug}`,
      updatedAt: w.updatedAt || 0,
      ownerCodeId: w.ownerCodeId || 'legacy',
      ownerLabel: w.ownerLabel,
    }
  }
  if (key.startsWith('card:')) {
    const slug = key.slice(5)
    const w = raw as StoredCardWork
    const title = w.card?.fullName?.trim() || w.card?.company?.trim() || `/c/${slug}`
    return {
      type: 'card',
      slug,
      title,
      url: `${origin}/c/${slug}`,
      updatedAt: w.updatedAt || 0,
      ownerCodeId: w.ownerCodeId || 'legacy',
      ownerLabel: w.ownerLabel,
    }
  }
  return null
}

async function listAllWorks(kv: KvNamespaceLike, origin: string): Promise<PublishedWorkItem[]> {
  const [bios, cards] = await Promise.all([
    listByPrefix<StoredBioWork>(kv, 'bio:'),
    listByPrefix<StoredCardWork>(kv, 'card:'),
  ])
  const out: PublishedWorkItem[] = []
  for (const b of bios) {
    const item = toPublishedWorkItem(b.key, b.value, origin)
    if (item) out.push(item)
  }
  for (const c of cards) {
    const item = toPublishedWorkItem(c.key, c.value, origin)
    if (item) out.push(item)
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt)
}

async function removeWorkFromOwnerCode(kv: KvNamespaceLike, ownerCodeId: string, type: WorkType, slug: string) {
  if (!ownerCodeId || ownerCodeId === 'admin' || ownerCodeId === 'legacy') return
  const allCodes = await listByPrefix<AccessCodeRecord>(kv, 'access:code:')
  for (const item of allCodes) {
    const rec = normalizeCodeRecord(item.value)
    if (rec.codeId === ownerCodeId) {
      rec.ownedWorks = rec.ownedWorks.filter((w) => !(w.type === type && w.slug === slug))
      await kv.put(item.key, JSON.stringify(rec))
      break
    }
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url
    const isHttps = url.protocol === 'https:'

    if (pathname === '/api/bio/health' && request.method === 'GET') {
      return json({
        ok: true,
        kvConfigured: Boolean(env.BIO_KV),
        authEnabled: Boolean(env.ADMIN_KEY || env.BIO_KV),
      })
    }

    if (pathname === '/api/auth/me' && request.method === 'GET') {
      const { session } = await resolveSession(request, env)
      return json(session)
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return json({ ok: true }, 200, { 'Set-Cookie': buildCookieHeader('', 0, isHttps) })
    }

    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const secret = getSigningSecret(env)
      if (!secret) {
        return json({ error: 'Authentication secrets are not configured on this Worker yet.' }, 503)
      }

      let body: { code?: string }
      try {
        body = (await request.json()) as { code?: string }
      } catch {
        return json({ error: 'Invalid JSON body.' }, 400)
      }

      const rawCode = String(body.code ?? '').trim()
      if (!rawCode) {
        return json({ error: 'Enter your QDR-XXXX-XXXX pass code or Admin key.' }, 400)
      }

      if (env.ADMIN_KEY && constantTimeEqual(rawCode, env.ADMIN_KEY.trim())) {
        const cookie = await signSessionCookie({ role: 'admin', exp: Date.now() + SESSION_TTL_MS }, secret)
        return json(
          {
            authEnabled: true,
            authenticated: true,
            tier: 'admin',
            label: 'Admin',
            codeId: 'admin',
            quota: 999,
            usedWorks: 0,
            ownedWorks: [],
            expiresAt: null,
            isExpired: false,
          } satisfies AccessSession,
          200,
          { 'Set-Cookie': buildCookieHeader(cookie, Math.floor(SESSION_TTL_MS / 1000), isHttps) },
        )
      }

      if (!env.BIO_KV) {
        return json({ error: 'Invalid access code.' }, 401)
      }

      const normalized = normalizeAccessCode(rawCode)
      const kvKey = `access:code:${normalized}`
      const rawRecord = await env.BIO_KV.get(kvKey)
      if (!rawRecord) {
        return json({ error: 'Invalid access code. Check the code and try again.' }, 401)
      }

      const record = normalizeCodeRecord(JSON.parse(rawRecord) as AccessCodeRecord)
      if (!record.active) {
        return json({ error: 'This pass code has been revoked by the administrator.' }, 403)
      }

      const expired = isCodeExpired(record)
      const updated: AccessCodeRecord = {
        ...record,
        useCount: (record.useCount ?? 0) + 1,
        lastUsedAt: Date.now(),
      }
      await env.BIO_KV.put(kvKey, JSON.stringify(updated))

      const cookie = await signSessionCookie(
        { role: 'user', code: normalized, exp: Date.now() + SESSION_TTL_MS },
        secret,
      )
      return json(
        {
          authEnabled: true,
          authenticated: true,
          tier: updated.tier,
          label: updated.label,
          codeId: updated.codeId,
          quota: updated.quota,
          usedWorks: updated.ownedWorks.length,
          ownedWorks: updated.ownedWorks,
          expiresAt: updated.expiresAt,
          isExpired: expired,
        } satisfies AccessSession,
        200,
        { 'Set-Cookie': buildCookieHeader(cookie, Math.floor(SESSION_TTL_MS / 1000), isHttps) },
      )
    }

    // ---------- PUBLIC ROUTES (/u/<slug>, /c/<slug>, /c/<slug>/vcard) ----------

    if (pathname.startsWith('/u/')) {
      const slug = normalizeSlug(pathname.slice(3).replace(/\/+$/, ''))
      if (!isValidSlug(slug)) {
        return new Response(notFoundHtml('u', slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      if (!env.BIO_KV) return json({ error: 'BIO_KV namespace not configured.' }, 503)
      const raw = await env.BIO_KV.get(`bio:${slug}`)
      if (!raw) {
        return new Response(notFoundHtml('u', slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      const record = JSON.parse(raw) as StoredBioWork
      return new Response(buildBioStandaloneHtml(record.bio), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        },
      })
    }

    if (pathname.startsWith('/c/')) {
      const rest = pathname.slice(3).replace(/\/+$/, '')
      const isVcardDownload = rest.endsWith('/vcard')
      const slug = normalizeSlug(isVcardDownload ? rest.slice(0, -'/vcard'.length) : rest)

      if (!isValidSlug(slug)) {
        return new Response(notFoundHtml('c', slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      if (!env.BIO_KV) return json({ error: 'BIO_KV namespace not configured.' }, 503)
      const raw = await env.BIO_KV.get(`card:${slug}`)
      if (!raw) {
        return new Response(notFoundHtml('c', slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      const record = JSON.parse(raw) as StoredCardWork

      if (isVcardDownload) {
        const vcf = buildCardVcardString(record.card, `${url.origin}/c/${slug}`)
        return new Response(vcf, {
          status: 200,
          headers: {
            'Content-Type': 'text/vcard; charset=utf-8',
            'Content-Disposition': `attachment; filename="${slug}.vcf"`,
            'Cache-Control': 'public, max-age=60',
          },
        })
      }

      return new Response(buildCardStandaloneHtml(record.card, slug), {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        },
      })
    }

    // ---------- PASS HOLDER "MY WORKS" & PUBLISHING APIS ----------

    if (pathname === '/api/my-works' && request.method === 'GET') {
      if (!env.BIO_KV) return json({ error: 'BIO_KV not configured.' }, 503)
      const { session } = await resolveSession(request, env)
      if (!session.authenticated || !session.codeId) {
        return json({ error: 'Pass code required.' }, 401)
      }
      const all = await listAllWorks(env.BIO_KV, url.origin)
      const works = session.tier === 'admin' ? all : all.filter((w) => w.ownerCodeId === session.codeId)
      return json({ works, session })
    }

    if ((pathname === '/api/publish/bio' || pathname === '/api/publish/card') && request.method === 'POST') {
      if (!env.BIO_KV) return json({ error: 'BIO_KV namespace is not configured yet.' }, 503)
      const { session, codeRecord } = await resolveSession(request, env)

      if (!session.authenticated) {
        return json({ error: 'Enter a valid QDR-XXXX-XXXX pass code to publish.' }, 401)
      }
      if (session.isExpired) {
        return json({ error: 'Your pass has expired. Renew your pass to publish or edit.' }, 403)
      }
      if (!canPublishNewWork(session)) {
        return json({ error: `Quota reached (${session.usedWorks}/${session.quota} works). Delete an item or upgrade your pass.` }, 403)
      }

      const contentLength = Number(request.headers.get('content-length') ?? 0)
      if (contentLength > MAX_PAYLOAD_BYTES) {
        return json({ error: 'Payload too large (max 512 KB).' }, 413)
      }

      const workType: WorkType = pathname === '/api/publish/bio' ? 'bio' : 'card'
      let body: { slug?: string; bio?: unknown; card?: unknown }
      try {
        body = (await request.json()) as { slug?: string; bio?: unknown; card?: unknown }
      } catch {
        return json({ error: 'Invalid JSON request body.' }, 400)
      }

      const slug = normalizeSlug(String(body.slug ?? ''))
      if (!isValidSlug(slug)) {
        return json({ error: 'Slug must be 3–40 lowercase letters, numbers, or hyphens (reserved names disallowed).' }, 400)
      }

      const key = `${workType}:${slug}`
      const existing = await env.BIO_KV.get(key)
      if (existing) {
        return json({ error: `/${workType === 'bio' ? 'u' : 'c'}/${slug} is already taken. Choose a different slug.` }, 409)
      }

      const ownerCodeId = session.codeId || 'admin'
      if (workType === 'bio') {
        const cleanBio = sanitizeBioInput(body.bio)
        if (!cleanBio) return json({ error: 'Add a display name or at least one valid link before publishing.' }, 400)
        const record: StoredBioWork = {
          type: 'bio',
          slug,
          bio: cleanBio,
          ownerCodeId,
          ownerLabel: session.label,
          updatedAt: Date.now(),
        }
        await env.BIO_KV.put(key, JSON.stringify(record))
      } else {
        const cleanCard = sanitizeCardInput(body.card)
        if (!cleanCard) return json({ error: 'Add a full name or company name before publishing.' }, 400)
        const record: StoredCardWork = {
          type: 'card',
          slug,
          card: cleanCard,
          ownerCodeId,
          ownerLabel: session.label,
          updatedAt: Date.now(),
        }
        await env.BIO_KV.put(key, JSON.stringify(record))
      }

      let nextOwned = session.ownedWorks
      if (codeRecord) {
        nextOwned = [...codeRecord.ownedWorks, { type: workType, slug }]
        await env.BIO_KV.put(
          `access:code:${codeRecord.code}`,
          JSON.stringify({ ...codeRecord, ownedWorks: nextOwned }),
        )
      }

      const publicPath = workType === 'bio' ? `/u/${slug}` : `/c/${slug}`
      return json({
        type: workType,
        slug,
        url: `${url.origin}${publicPath}`,
        usedWorks: nextOwned.length,
        ownedWorks: nextOwned,
      }, 201)
    }

    if (pathname.startsWith('/api/works/')) {
      if (!env.BIO_KV) return json({ error: 'BIO_KV not configured.' }, 503)
      const parts = pathname.slice('/api/works/'.length).split('/')
      const workType = parts[0] as WorkType
      const slug = normalizeSlug(parts[1] ?? '')

      if ((workType !== 'bio' && workType !== 'card') || !isValidSlug(slug)) {
        return json({ error: 'Invalid work identifier.' }, 400)
      }

      const { session, codeRecord } = await resolveSession(request, env)
      if (!session.authenticated || !session.codeId) {
        return json({ error: 'Pass code required.' }, 401)
      }

      const key = `${workType}:${slug}`
      const raw = await env.BIO_KV.get(key)
      if (!raw) return json({ error: 'Work not found.' }, 404)
      const stored = JSON.parse(raw) as StoredWork

      if (session.tier !== 'admin' && stored.ownerCodeId !== session.codeId) {
        return json({ error: 'You do not own this published work.' }, 403)
      }

      if (request.method === 'GET') {
        return json({
          type: workType,
          slug,
          url: `${url.origin}/${workType === 'bio' ? 'u' : 'c'}/${slug}`,
          bio: workType === 'bio' ? (stored as StoredBioWork).bio : undefined,
          card: workType === 'card' ? (stored as StoredCardWork).card : undefined,
        })
      }

      if (!canWriteWithSession(session)) {
        return json({ error: 'Your pass has expired. Editing and deleting are locked.' }, 403)
      }

      if (request.method === 'PUT') {
        let body: { bio?: unknown; card?: unknown }
        try {
          body = (await request.json()) as { bio?: unknown; card?: unknown }
        } catch {
          return json({ error: 'Invalid JSON request body.' }, 400)
        }

        if (workType === 'bio') {
          const cleanBio = sanitizeBioInput(body.bio)
          if (!cleanBio) return json({ error: 'Invalid Link-in-Bio data.' }, 400)
          const next: StoredBioWork = { ...stored as StoredBioWork, bio: cleanBio, updatedAt: Date.now() }
          await env.BIO_KV.put(key, JSON.stringify(next))
        } else {
          const cleanCard = sanitizeCardInput(body.card)
          if (!cleanCard) return json({ error: 'Invalid Business Card data.' }, 400)
          const next: StoredCardWork = { ...stored as StoredCardWork, card: cleanCard, updatedAt: Date.now() }
          await env.BIO_KV.put(key, JSON.stringify(next))
        }
        return json({
          type: workType,
          slug,
          url: `${url.origin}/${workType === 'bio' ? 'u' : 'c'}/${slug}`,
        })
      }

      if (request.method === 'DELETE') {
        await env.BIO_KV.delete(key)
        let nextOwned = session.ownedWorks
        if (codeRecord) {
          nextOwned = codeRecord.ownedWorks.filter((w) => !(w.type === workType && w.slug === slug))
          await env.BIO_KV.put(
            `access:code:${codeRecord.code}`,
            JSON.stringify({ ...codeRecord, ownedWorks: nextOwned }),
          )
        }
        return json({ ok: true, usedWorks: nextOwned.length, ownedWorks: nextOwned })
      }
    }

    // ---------- ADMIN ROUTES (ADMIN_KEY REQUIRED) ----------

    if (pathname.startsWith('/api/admin/')) {
      const { session } = await resolveSession(request, env)
      if (session.tier !== 'admin') {
        return json({ error: 'Admin access required.' }, 403)
      }
      if (!env.BIO_KV) {
        return json({ error: 'BIO_KV namespace is not configured.' }, 503)
      }

      if (pathname === '/api/admin/codes' && request.method === 'GET') {
        const rawCodes = await listByPrefix<AccessCodeRecord>(env.BIO_KV, 'access:code:')
        const codes = rawCodes
          .map((c) => normalizeCodeRecord(c.value))
          .sort((a, b) => b.createdAt - a.createdAt)
        return json({ codes })
      }

      if (pathname === '/api/admin/codes' && request.method === 'POST') {
        let body: { label?: string; tier?: PassTier; quota?: number; expiresInDays?: number | null }
        try {
          body = (await request.json()) as {
            label?: string
            tier?: PassTier
            quota?: number
            expiresInDays?: number | null
          }
        } catch {
          return json({ error: 'Invalid JSON body.' }, 400)
        }

        const label = String(body.label ?? '').trim().slice(0, 60) || 'Quadra Member'
        const tier: PassTier = body.tier === 'agency' ? 'agency' : 'pro'
        const defaultQuota = tier === 'agency' ? 20 : 2
        const quota = Math.max(1, Math.min(200, Math.round(Number(body.quota) || defaultQuota)))
        const days = body.expiresInDays === null || body.expiresInDays === undefined ? null : Number(body.expiresInDays)
        const expiresAt = days && Number.isFinite(days) && days > 0 ? Date.now() + days * 86_400_000 : null

        const bytes = new Uint8Array(8)
        crypto.getRandomValues(bytes)
        const code = formatPassCodeFromBytes(bytes)
        const codeId = await sha256Hex(code)

        const record: AccessCodeRecord = {
          codeId,
          code,
          label,
          tier,
          quota,
          ownedWorks: [],
          active: true,
          createdAt: Date.now(),
          expiresAt,
          useCount: 0,
        }
        await env.BIO_KV.put(`access:code:${code}`, JSON.stringify(record))
        return json({ code: record }, 201)
      }

      if (pathname.startsWith('/api/admin/codes/')) {
        const targetCode = normalizeAccessCode(pathname.slice('/api/admin/codes/'.length))
        if (!targetCode) return json({ error: 'Code is required.' }, 400)
        const kvKey = `access:code:${targetCode}`

        if (request.method === 'PATCH') {
          const raw = await env.BIO_KV.get(kvKey)
          if (!raw) return json({ error: 'Code not found.' }, 404)
          const record = normalizeCodeRecord(JSON.parse(raw) as AccessCodeRecord)
          const patchBody = (await request.json().catch(() => ({}))) as {
            active?: boolean
            quota?: number
            extendDays?: number | null
          }
          if (typeof patchBody.active === 'boolean') record.active = patchBody.active
          if (typeof patchBody.quota === 'number') {
            record.quota = Math.max(1, Math.min(200, Math.round(patchBody.quota)))
          }
          if (patchBody.extendDays === null) {
            record.expiresAt = null
          } else if (typeof patchBody.extendDays === 'number' && patchBody.extendDays > 0) {
            const base = record.expiresAt && record.expiresAt > Date.now() ? record.expiresAt : Date.now()
            record.expiresAt = base + patchBody.extendDays * 86_400_000
          }
          await env.BIO_KV.put(kvKey, JSON.stringify(record))
          return json({ code: record })
        }

        if (request.method === 'DELETE') {
          await env.BIO_KV.delete(kvKey)
          return json({ ok: true })
        }
      }

      if (pathname === '/api/admin/works' && request.method === 'GET') {
        const works = await listAllWorks(env.BIO_KV, url.origin)
        return json({ works })
      }

      if (pathname.startsWith('/api/admin/works/') && request.method === 'DELETE') {
        const parts = pathname.slice('/api/admin/works/'.length).split('/')
        const workType = parts[0] as WorkType
        const slug = normalizeSlug(parts[1] ?? '')
        if ((workType !== 'bio' && workType !== 'card') || !isValidSlug(slug)) {
          return json({ error: 'Invalid work identifier.' }, 400)
        }
        const key = `${workType}:${slug}`
        const raw = await env.BIO_KV.get(key)
        if (raw) {
          const stored = JSON.parse(raw) as StoredWork
          await env.BIO_KV.delete(key)
          await removeWorkFromOwnerCode(env.BIO_KV, stored.ownerCodeId, workType, slug)
        }
        return json({ ok: true })
      }
    }

    return env.ASSETS.fetch(request)
  },
}
