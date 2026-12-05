import { buildBioStandaloneHtml, hasBioContent, sanitizeSafeUrl } from '../src/lib/linkBio'
import type { LinkBioData } from '../src/lib/linkBio'
import {
  FREE_MAX_BIO_LINKS,
  canClaimAgencySlug,
  formatPassCodeFromBytes,
  hasProFeatures,
  isCodeExpired,
  isPassUsable,
  normalizeAccessCode,
} from '../src/lib/access'
import type { AccessCodeRecord, AccessSession, PassTier } from '../src/lib/access'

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

interface StoredBioRecord {
  bio: LinkBioData
  editTokenHash: string
  ownerCode?: string
  updatedAt: number
}

interface CookiePayload {
  role: 'admin' | 'user'
  code?: string
  exp: number
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const MAX_PAYLOAD_BYTES = 512 * 1024
const RESERVED_SLUGS = new Set(['api', 'admin', 'app', 'assets', 'bio', 'card', 'qr', 'static', 'sw'])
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

function generateToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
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

async function resolveSession(
  request: Request,
  env: Env,
): Promise<{ session: AccessSession; codeRecord: AccessCodeRecord | null }> {
  const authEnabled = Boolean(env.ADMIN_KEY || env.BIO_KV)
  const freeSession: AccessSession = {
    authEnabled,
    authenticated: false,
    tier: 'free',
    maxPages: 1,
    ownedSlugs: [],
    expiresAt: null,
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
        maxPages: 999,
        ownedSlugs: [],
        expiresAt: null,
      },
      codeRecord: null,
    }
  }

  if (payload.role === 'user' && payload.code && env.BIO_KV) {
    const raw = await env.BIO_KV.get(`access:code:${payload.code}`)
    if (!raw) return { session: freeSession, codeRecord: null }
    const record = JSON.parse(raw) as AccessCodeRecord
    if (!isPassUsable(record)) return { session: freeSession, codeRecord: null }
    return {
      session: {
        authEnabled,
        authenticated: true,
        tier: record.tier,
        label: record.label,
        maxPages: record.maxPages,
        ownedSlugs: record.ownedSlugs ?? [],
        expiresAt: record.expiresAt,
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

function sanitizeBioInput(raw: unknown, allowPro: boolean): LinkBioData | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Partial<LinkBioData>
  if (!Array.isArray(obj.links)) return null

  const mappedLinks = obj.links.slice(0, 50).map((l, idx) => ({
    id: typeof l?.id === 'string' ? l.id.slice(0, 40) : `link-${idx + 1}`,
    title: typeof l?.title === 'string' ? l.title.slice(0, 120) : '',
    url: typeof l?.url === 'string' ? sanitizeSafeUrl(l.url) : '',
    subtitle: typeof l?.subtitle === 'string' ? l.subtitle.slice(0, 160) : '',
    icon: l?.icon ?? 'link',
    featured: Boolean(l?.featured),
    enabled: l?.enabled !== false,
  }))

  let enabledSeen = 0
  const cleanLinks = allowPro
    ? mappedLinks
    : mappedLinks.map((l) => {
        if (!l.enabled) return l
        enabledSeen += 1
        return enabledSeen <= FREE_MAX_BIO_LINKS ? l : { ...l, enabled: false }
      })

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
    hideBranding: allowPro ? Boolean(obj.hideBranding) : false,
  }

  return hasBioContent(clean) ? clean : null
}

function notFoundHtml(slug: string): string {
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
    <h1>/u/${safeSlug} is available</h1>
    <p>No Link-in-Bio page is published at this address yet.</p>
    <a href="/">Create yours in Quadra</a>
  </div>
</body>
</html>`
}

async function listAllCodes(kv: KvNamespaceLike): Promise<AccessCodeRecord[]> {
  const items: AccessCodeRecord[] = []
  let cursor: string | undefined
  do {
    const res = await kv.list({ prefix: 'access:code:', cursor, limit: 100 })
    const values = await Promise.all(res.keys.map((k) => kv.get(k.name)))
    for (const raw of values) {
      if (!raw) continue
      try {
        items.push(JSON.parse(raw) as AccessCodeRecord)
      } catch {
        // skip malformed
      }
    }
    cursor = res.list_complete ? undefined : res.cursor
  } while (cursor)

  return items.sort((a, b) => b.createdAt - a.createdAt)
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
      return json(
        { ok: true },
        200,
        { 'Set-Cookie': buildCookieHeader('', 0, isHttps) },
      )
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
        return json({ error: 'Enter your access code or admin key.' }, 400)
      }

      if (env.ADMIN_KEY && constantTimeEqual(rawCode, env.ADMIN_KEY.trim())) {
        const cookie = await signSessionCookie({ role: 'admin', exp: Date.now() + SESSION_TTL_MS }, secret)
        return json(
          {
            authEnabled: true,
            authenticated: true,
            tier: 'admin',
            label: 'Admin',
            maxPages: 999,
            ownedSlugs: [],
            expiresAt: null,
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

      const record = JSON.parse(rawRecord) as AccessCodeRecord
      if (!record.active) {
        return json({ error: 'This pass code has been revoked.' }, 403)
      }
      if (isCodeExpired(record)) {
        return json(
          { error: 'This pass code has expired. Your published pages remain online, but editing is locked.' },
          403,
        )
      }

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
          maxPages: updated.maxPages,
          ownedSlugs: updated.ownedSlugs ?? [],
          expiresAt: updated.expiresAt,
        } satisfies AccessSession,
        200,
        { 'Set-Cookie': buildCookieHeader(cookie, Math.floor(SESSION_TTL_MS / 1000), isHttps) },
      )
    }

    // Admin Pass Code Management Routes
    if (pathname.startsWith('/api/admin/codes')) {
      const { session } = await resolveSession(request, env)
      if (session.tier !== 'admin') {
        return json({ error: 'Admin access required.' }, 403)
      }
      if (!env.BIO_KV) {
        return json({ error: 'BIO_KV namespace is not configured.' }, 503)
      }

      if (pathname === '/api/admin/codes' && request.method === 'GET') {
        const codes = await listAllCodes(env.BIO_KV)
        return json({ codes })
      }

      if (pathname === '/api/admin/codes' && request.method === 'POST') {
        let body: { label?: string; tier?: PassTier; maxPages?: number; expiresInDays?: number | null }
        try {
          body = (await request.json()) as {
            label?: string
            tier?: PassTier
            maxPages?: number
            expiresInDays?: number | null
          }
        } catch {
          return json({ error: 'Invalid JSON body.' }, 400)
        }

        const label = String(body.label ?? '').trim().slice(0, 60) || 'Quadra Member'
        const tier: PassTier = body.tier === 'agency' ? 'agency' : 'pro'
        const maxPages =
          tier === 'agency' ? Math.max(2, Math.min(100, Math.round(Number(body.maxPages) || 10))) : 1
        const days = body.expiresInDays === null || body.expiresInDays === undefined ? null : Number(body.expiresInDays)
        const expiresAt = days && Number.isFinite(days) && days > 0 ? Date.now() + days * 86_400_000 : null

        const bytes = new Uint8Array(8)
        crypto.getRandomValues(bytes)
        const code = formatPassCodeFromBytes(bytes)

        const record: AccessCodeRecord = {
          code,
          label,
          tier,
          maxPages,
          ownedSlugs: [],
          active: true,
          createdAt: Date.now(),
          expiresAt,
          useCount: 0,
        }
        await env.BIO_KV.put(`access:code:${code}`, JSON.stringify(record))
        return json({ code: record }, 201)
      }

      const targetCode = normalizeAccessCode(pathname.slice('/api/admin/codes/'.length))
      if (!targetCode) return json({ error: 'Code is required.' }, 400)
      const kvKey = `access:code:${targetCode}`

      if (request.method === 'PATCH') {
        const raw = await env.BIO_KV.get(kvKey)
        if (!raw) return json({ error: 'Code not found.' }, 404)
        const record = JSON.parse(raw) as AccessCodeRecord
        const patchBody = (await request.json().catch(() => ({}))) as { active?: boolean; maxPages?: number }
        if (typeof patchBody.active === 'boolean') record.active = patchBody.active
        if (typeof patchBody.maxPages === 'number' && record.tier === 'agency') {
          record.maxPages = Math.max(2, Math.min(100, Math.round(patchBody.maxPages)))
        }
        await env.BIO_KV.put(kvKey, JSON.stringify(record))
        return json({ code: record })
      }

      if (request.method === 'DELETE') {
        await env.BIO_KV.delete(kvKey)
        return json({ ok: true })
      }
    }

    // Serve hosted Link-in-Bio HTML pages at /u/<slug> (always public!)
    if (pathname.startsWith('/u/')) {
      const slug = normalizeSlug(pathname.slice(3).replace(/\/+$/, ''))
      if (!isValidSlug(slug)) {
        return new Response(notFoundHtml(slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      if (!env.BIO_KV) {
        return json({ error: 'Hosted Link-in-Bio requires a BIO_KV namespace binding.' }, 503)
      }
      const raw = await env.BIO_KV.get(`bio:${slug}`)
      if (!raw) {
        return new Response(notFoundHtml(slug), {
          status: 404,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      const record = JSON.parse(raw) as StoredBioRecord
      const html = buildBioStandaloneHtml(record.bio)
      return new Response(html, {
        status: 200,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'public, max-age=60, stale-while-revalidate=300',
        },
      })
    }

    // Agency / Admin: load a managed page's JSON to edit it
    if (pathname.startsWith('/api/bio/load/') && request.method === 'GET') {
      if (!env.BIO_KV) return json({ error: 'BIO_KV not configured.' }, 503)
      const { session, codeRecord } = await resolveSession(request, env)
      const slug = normalizeSlug(pathname.slice('/api/bio/load/'.length))
      const canLoad =
        session.tier === 'admin' ||
        (session.tier === 'agency' && Boolean(codeRecord?.ownedSlugs?.includes(slug)))
      if (!canLoad) return json({ error: 'Unauthorized.' }, 403)
      const raw = await env.BIO_KV.get(`bio:${slug}`)
      if (!raw) return json({ error: 'Page not found.' }, 404)
      const record = JSON.parse(raw) as StoredBioRecord
      return json({ slug, bio: record.bio, url: `${url.origin}/u/${slug}` })
    }

    // API: Publish or update a Link-in-Bio page (Free, Pro, Agency, or Admin)
    if (pathname === '/api/bio' && request.method === 'POST') {
      if (!env.BIO_KV) {
        return json({ error: 'BIO_KV namespace is not configured on this Worker yet.' }, 503)
      }
      const contentLength = Number(request.headers.get('content-length') ?? 0)
      if (contentLength > MAX_PAYLOAD_BYTES) {
        return json({ error: 'Payload is too large (max 512 KB). Try a smaller avatar photo.' }, 413)
      }

      let body: { slug?: string; editToken?: string; bio?: unknown }
      try {
        body = (await request.json()) as { slug?: string; editToken?: string; bio?: unknown }
      } catch {
        return json({ error: 'Invalid JSON request body.' }, 400)
      }

      const slug = normalizeSlug(String(body.slug ?? ''))
      if (!isValidSlug(slug)) {
        return json({ error: 'Slug must be 3–40 characters using lowercase letters, numbers, or hyphens.' }, 400)
      }

      const { session, codeRecord } = await resolveSession(request, env)
      const allowPro = hasProFeatures(session.tier)

      const cleanBio = sanitizeBioInput(body.bio, allowPro)
      if (!cleanBio) {
        return json({ error: 'Add a display name or at least one valid link before publishing.' }, 400)
      }

      const key = `bio:${slug}`
      const existingRaw = await env.BIO_KV.get(key)
      let editToken = typeof body.editToken === 'string' ? body.editToken.trim() : ''

      const isAgencyOwner = Boolean(codeRecord && codeRecord.tier === 'agency' && codeRecord.ownedSlugs.includes(slug))
      const canBypassEditToken = session.tier === 'admin' || isAgencyOwner

      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as StoredBioRecord
        if (!canBypassEditToken) {
          if (!editToken || (await sha256Hex(editToken)) !== existing.editTokenHash) {
            return json({ error: `The slug "/u/${slug}" is already claimed. Choose a different handle.` }, 409)
          }
        } else if (!editToken) {
          editToken = generateToken()
        }
      } else {
        if (session.tier === 'agency' && codeRecord) {
          if (!canClaimAgencySlug('agency', codeRecord.ownedSlugs, codeRecord.maxPages, slug)) {
            return json(
              { error: `Agency limit reached (${codeRecord.ownedSlugs.length}/${codeRecord.maxPages} pages).` },
              403,
            )
          }
        }
        editToken = generateToken()
      }

      const record: StoredBioRecord = {
        bio: cleanBio,
        editTokenHash: existingRaw
          ? (JSON.parse(existingRaw) as StoredBioRecord).editTokenHash
          : await sha256Hex(editToken),
        ownerCode: codeRecord?.code,
        updatedAt: Date.now(),
      }
      await env.BIO_KV.put(key, JSON.stringify(record))

      let updatedSlugs = session.ownedSlugs
      if (codeRecord && codeRecord.tier === 'agency' && !codeRecord.ownedSlugs.includes(slug)) {
        updatedSlugs = [...codeRecord.ownedSlugs, slug]
        await env.BIO_KV.put(
          `access:code:${codeRecord.code}`,
          JSON.stringify({ ...codeRecord, ownedSlugs: updatedSlugs }),
        )
      }

      return json({
        slug,
        url: `${url.origin}/u/${slug}`,
        editToken,
        ownedSlugs: updatedSlugs,
      })
    }

    // API: Delete / unpublish a hosted Link-in-Bio page
    if (pathname.startsWith('/api/bio/') && request.method === 'DELETE') {
      if (!env.BIO_KV) {
        return json({ error: 'BIO_KV namespace is not configured.' }, 503)
      }
      const slug = normalizeSlug(pathname.slice('/api/bio/'.length))
      if (!isValidSlug(slug)) {
        return json({ error: 'Invalid slug.' }, 400)
      }
      const key = `bio:${slug}`
      const existingRaw = await env.BIO_KV.get(key)
      if (!existingRaw) {
        return json({ ok: true })
      }

      const { session, codeRecord } = await resolveSession(request, env)
      const isAgencyOwner = Boolean(codeRecord && codeRecord.tier === 'agency' && codeRecord.ownedSlugs.includes(slug))
      const existing = JSON.parse(existingRaw) as StoredBioRecord
      const token = (request.headers.get('x-edit-token') ?? '').trim()

      if (session.tier !== 'admin' && !isAgencyOwner) {
        if (!token || (await sha256Hex(token)) !== existing.editTokenHash) {
          return json({ error: 'Unauthorized to unpublish this page.' }, 403)
        }
      }

      await env.BIO_KV.delete(key)

      let updatedSlugs = session.ownedSlugs
      if (codeRecord && codeRecord.tier === 'agency' && codeRecord.ownedSlugs.includes(slug)) {
        updatedSlugs = codeRecord.ownedSlugs.filter((s) => s !== slug)
        await env.BIO_KV.put(
          `access:code:${codeRecord.code}`,
          JSON.stringify({ ...codeRecord, ownedSlugs: updatedSlugs }),
        )
      }

      return json({ ok: true, ownedSlugs: updatedSlugs })
    }

    return env.ASSETS.fetch(request)
  },
}
