import { buildBioStandaloneHtml, hasBioContent, sanitizeSafeUrl } from '../src/lib/linkBio'
import type { LinkBioData } from '../src/lib/linkBio'

interface KvNamespaceLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
}

interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>
}

export interface Env {
  ASSETS: AssetsFetcherLike
  BIO_KV?: KvNamespaceLike
}

interface StoredBioRecord {
  bio: LinkBioData
  editTokenHash: string
  updatedAt: number
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
const MAX_PAYLOAD_BYTES = 512 * 1024
const RESERVED_SLUGS = new Set(['api', 'admin', 'app', 'assets', 'bio', 'card', 'qr', 'static', 'sw'])

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function generateToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const { pathname } = url

    // Health check so the client UI knows whether Workers KV hosting is configured
    if (pathname === '/api/bio/health' && request.method === 'GET') {
      return json({ ok: true, kvConfigured: Boolean(env.BIO_KV) })
    }

    // Serve hosted Link-in-Bio HTML pages at /u/<slug>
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

    // API: Publish or update a Link-in-Bio page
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

      const cleanBio = sanitizeBioInput(body.bio)
      if (!cleanBio) {
        return json({ error: 'Add a display name or at least one valid link before publishing.' }, 400)
      }

      const key = `bio:${slug}`
      const existingRaw = await env.BIO_KV.get(key)
      let editToken = typeof body.editToken === 'string' ? body.editToken.trim() : ''

      if (existingRaw) {
        const existing = JSON.parse(existingRaw) as StoredBioRecord
        if (!editToken || (await sha256Hex(editToken)) !== existing.editTokenHash) {
          return json({ error: `The slug "/u/${slug}" is already claimed. Choose a different handle.` }, 409)
        }
      } else {
        editToken = generateToken()
      }

      const record: StoredBioRecord = {
        bio: cleanBio,
        editTokenHash: await sha256Hex(editToken),
        updatedAt: Date.now(),
      }
      await env.BIO_KV.put(key, JSON.stringify(record))

      return json({
        slug,
        url: `${url.origin}/u/${slug}`,
        editToken,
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
      const existing = JSON.parse(existingRaw) as StoredBioRecord
      const token = (request.headers.get('x-edit-token') ?? '').trim()
      if (!token || (await sha256Hex(token)) !== existing.editTokenHash) {
        return json({ error: 'Unauthorized to unpublish this page.' }, 403)
      }
      await env.BIO_KV.delete(key)
      return json({ ok: true })
    }

    return env.ASSETS.fetch(request)
  },
}
