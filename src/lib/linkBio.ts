/**
 * Link-in-Bio data model, themes, compact shareable URL codec, vCard helper, and standalone HTML exporter.
 * Pure functions only (no DOM) so everything can be unit-tested in Node.
 */

import { buildPayload, normalizeUrl } from './payload'
import type { SocialPlatform } from './payload'

export type BioThemeId = 'indigo' | 'obsidian' | 'botanical' | 'sunset' | 'cream' | 'ocean'
export type BioButtonStyle = 'pill' | 'rounded' | 'sharp'
export type BioLinkIcon = 'link' | 'globe' | 'shop' | 'video' | 'calendar' | 'mail' | 'code' | 'music' | 'file'
export type BioAvatarMode = 'initials' | 'emoji' | 'url' | 'upload'

export interface BioLinkItem {
  id: string
  title: string
  url: string
  subtitle: string
  icon: BioLinkIcon
  featured: boolean
  enabled: boolean
}

export type BioSocialKey =
  | 'instagram'
  | 'x'
  | 'linkedin'
  | 'github'
  | 'youtube'
  | 'tiktok'
  | 'whatsapp'
  | 'email'
  | 'telegram'

export type BioSocialLinks = Partial<Record<BioSocialKey, string>>

export interface LinkBioData {
  displayName: string
  handle: string
  headline: string
  bio: string
  avatarMode: BioAvatarMode
  avatarEmoji: string
  avatarUrl: string
  avatarUpload: string | null
  theme: BioThemeId
  accentColor: string
  buttonStyle: BioButtonStyle
  links: BioLinkItem[]
  socials: BioSocialLinks
  showSaveContact: boolean
  contactEmail: string
  contactPhone: string
  contactOrg: string
  customHostedUrl: string
  hideBranding?: boolean
}

export interface BioThemeMeta {
  id: BioThemeId
  name: string
  bgCss: string
  cardBg: string
  cardText: string
  cardBorder: string
  pageText: string
  mutedText: string
  defaultAccent: string
  accentText: string
  isDark: boolean
}

export const BIO_THEMES: BioThemeMeta[] = [
  {
    id: 'indigo',
    name: 'Quadra Indigo',
    bgCss: 'linear-gradient(180deg, #eef0f8 0%, #e5e8ff 100%)',
    cardBg: '#ffffff',
    cardText: '#111426',
    cardBorder: '#d5d9ec',
    pageText: '#111426',
    mutedText: '#52587a',
    defaultAccent: '#3b33f5',
    accentText: '#ffffff',
    isDark: false,
  },
  {
    id: 'obsidian',
    name: 'Obsidian',
    bgCss: 'radial-gradient(circle at top, #1f2447 0%, #0b0e1a 68%)',
    cardBg: '#151a2e',
    cardText: '#f1f4ff',
    cardBorder: '#2a3357',
    pageText: '#f1f4ff',
    mutedText: '#9da6cc',
    defaultAccent: '#635bff',
    accentText: '#ffffff',
    isDark: true,
  },
  {
    id: 'botanical',
    name: 'Botanical',
    bgCss: 'linear-gradient(180deg, #eef6f0 0%, #dfeee4 100%)',
    cardBg: '#ffffff',
    cardText: '#12261c',
    cardBorder: '#c5dccb',
    pageText: '#12261c',
    mutedText: '#496857',
    defaultAccent: '#0f6b47',
    accentText: '#ffffff',
    isDark: false,
  },
  {
    id: 'sunset',
    name: 'Sunset Studio',
    bgCss: 'linear-gradient(145deg, #2b1055 0%, #7b1fa2 52%, #e65100 100%)',
    cardBg: 'rgba(255, 255, 255, 0.14)',
    cardText: '#ffffff',
    cardBorder: 'rgba(255, 255, 255, 0.28)',
    pageText: '#ffffff',
    mutedText: 'rgba(255, 255, 255, 0.82)',
    defaultAccent: '#ff7043',
    accentText: '#ffffff',
    isDark: true,
  },
  {
    id: 'cream',
    name: 'Editorial Cream',
    bgCss: 'linear-gradient(180deg, #faf6f0 0%, #f3ece1 100%)',
    cardBg: '#fffdf9',
    cardText: '#231b16',
    cardBorder: '#dfd4c4',
    pageText: '#231b16',
    mutedText: '#6d5e52',
    defaultAccent: '#9a3412',
    accentText: '#ffffff',
    isDark: false,
  },
  {
    id: 'ocean',
    name: 'Oceanic',
    bgCss: 'linear-gradient(160deg, #042f4b 0%, #0b5a8a 58%, #0284c7 100%)',
    cardBg: 'rgba(255, 255, 255, 0.13)',
    cardText: '#f8fafc',
    cardBorder: 'rgba(255, 255, 255, 0.25)',
    pageText: '#f8fafc',
    mutedText: 'rgba(248, 250, 252, 0.8)',
    defaultAccent: '#38bdf8',
    accentText: '#082f49',
    isDark: true,
  },
]

export const DEFAULT_LINK_BIO: LinkBioData = {
  displayName: '',
  handle: '',
  headline: '',
  bio: '',
  avatarMode: 'initials',
  avatarEmoji: '✨',
  avatarUrl: '',
  avatarUpload: null,
  theme: 'indigo',
  accentColor: '#3b33f5',
  buttonStyle: 'pill',
  links: [
    {
      id: 'link-1',
      title: '',
      url: '',
      subtitle: '',
      icon: 'link',
      featured: false,
      enabled: true,
    },
  ],
  socials: {},
  showSaveContact: false,
  contactEmail: '',
  contactPhone: '',
  contactOrg: '',
  customHostedUrl: '',
}

export const SAMPLE_LINK_BIO: LinkBioData = {
  displayName: 'Houssem Eddine Saifi',
  handle: '@houssemcode',
  headline: 'Software Engineer · Open Source Builder',
  bio: 'Building fast, privacy-first web tools in the browser. Explore my latest projects, portfolio, and writing.',
  avatarMode: 'initials',
  avatarEmoji: '⚡',
  avatarUrl: '',
  avatarUpload: null,
  theme: 'indigo',
  accentColor: '#3b33f5',
  buttonStyle: 'pill',
  links: [
    {
      id: 's-1',
      title: 'Quadra Studio — Free QR & Card Suite',
      url: 'https://github.com/Houssemcode/qr-studio',
      subtitle: '100% client-side · Offline ready',
      icon: 'code',
      featured: true,
      enabled: true,
    },
    {
      id: 's-2',
      title: 'GitHub Projects & Repositories',
      url: 'https://github.com/Houssemcode',
      subtitle: 'Open-source tools & experiments',
      icon: 'globe',
      featured: false,
      enabled: true,
    },
    {
      id: 's-3',
      title: 'Book a 20-min Coffee Chat',
      url: 'https://cal.com',
      subtitle: 'Product engineering & consulting',
      icon: 'calendar',
      featured: false,
      enabled: true,
    },
    {
      id: 's-4',
      title: 'Read Engineering Notes',
      url: 'https://example.com/notes',
      subtitle: 'Web performance & PWA craft',
      icon: 'file',
      featured: false,
      enabled: true,
    },
  ],
  socials: {
    github: 'Houssemcode',
    linkedin: 'houssemcode',
    x: 'houssemcode',
    email: 'hello@quadra.studio',
  },
  showSaveContact: true,
  contactEmail: 'hello@quadra.studio',
  contactPhone: '+213 555 01 23 45',
  contactOrg: 'Quadra Studio',
  customHostedUrl: '',
}

const BIO_DRAFT_KEY = 'quadra:bio:v1'
const BIO_HASH_PREFIX = '#bio='
const VALID_THEMES = new Set<string>(BIO_THEMES.map((t) => t.id))
const VALID_BTN_STYLES = new Set<string>(['pill', 'rounded', 'sharp'])
const VALID_ICONS = new Set<string>(['link', 'globe', 'shop', 'video', 'calendar', 'mail', 'code', 'music', 'file'])

export function getThemeMeta(id: BioThemeId): BioThemeMeta {
  return BIO_THEMES.find((t) => t.id === id) ?? BIO_THEMES[0]
}

export function getBioInitials(name: string): string {
  const clean = name.trim()
  if (!clean) return 'Q'
  const words = clean.split(/\s+/).filter(Boolean)
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0] ?? ''}${words[words.length - 1][0] ?? ''}`.toUpperCase()
}

/** Ensures a link URL uses a safe scheme (http/https/mailto/tel) and never javascript:/data:. */
export function sanitizeSafeUrl(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return ''
  const normalized = normalizeUrl(trimmed)
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
      return normalized
    }
    return ''
  } catch {
    return ''
  }
}

export function resolveSocialUrl(key: BioSocialKey, rawInput: string): string {
  const raw = rawInput.trim()
  if (!raw) return ''

  if (/^(https?:\/\/|mailto:|tel:)/i.test(raw)) {
    return sanitizeSafeUrl(raw)
  }

  if (key === 'email') {
    const addr = raw.replace(/^mailto:/i, '').trim()
    return addr.includes('@') ? `mailto:${addr}` : ''
  }

  if (key === 'whatsapp') {
    const digits = raw.replace(/\D/g, '')
    return digits.length >= 6 ? `https://wa.me/${digits}` : ''
  }

  const socialPlatforms: Partial<Record<BioSocialKey, SocialPlatform>> = {
    instagram: 'instagram',
    tiktok: 'tiktok',
    telegram: 'telegram',
    x: 'x',
    linkedin: 'linkedin',
    youtube: 'youtube',
    github: 'github',
  }

  const platform = socialPlatforms[key]
  if (!platform) return ''
  const res = buildPayload('social', { platform, handle: raw })
  return res.problem ? '' : res.value
}

export function buildBioVcardString(bio: LinkBioData): string {
  const name = bio.displayName.trim() || bio.handle.replace(/^@/, '').trim() || bio.contactOrg.trim() || 'Contact'
  const parts = name.split(/\s+/).filter(Boolean)
  const firstName = parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0] ?? ''
  const lastName = parts.length > 1 ? parts[parts.length - 1] : ''
  const firstLink = bio.links.find((l) => l.enabled && sanitizeSafeUrl(l.url))
  const site = bio.customHostedUrl.trim() || (firstLink ? sanitizeSafeUrl(firstLink.url) : '')

  const res = buildPayload('vcard', {
    firstName,
    lastName,
    organization: bio.contactOrg,
    jobTitle: bio.headline,
    mobile: bio.contactPhone,
    workPhone: '',
    email: bio.contactEmail || bio.socials.email || '',
    website: site,
    street: '',
    city: '',
    region: '',
    postalCode: '',
    country: '',
    note: bio.bio,
  })
  return res.value
}

/* ---------- Compact UTF-8 Base64URL Hash Codec ---------- */

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : Buffer.from(bytes).toString('base64')
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4)
  if (typeof atob === 'function') {
    const binary = atob(padded)
    const out = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
    return out
  }
  return new Uint8Array(Buffer.from(padded, 'base64'))
}

interface CompactBioPayload {
  v: 1
  n?: string
  h?: string
  hl?: string
  b?: string
  am?: BioAvatarMode
  ae?: string
  au?: string
  t?: BioThemeId
  ac?: string
  bs?: BioButtonStyle
  l?: [string, string, string?, BioLinkIcon?, number?][] // [title, url, subtitle, icon, featured(1|0)]
  s?: BioSocialLinks
  sc?: 1
  ce?: string
  cp?: string
  co?: string
}

export function encodeBioToHash(bio: LinkBioData): string {
  const compact: CompactBioPayload = { v: 1 }
  if (bio.displayName.trim()) compact.n = bio.displayName.trim()
  if (bio.handle.trim()) compact.h = bio.handle.trim()
  if (bio.headline.trim()) compact.hl = bio.headline.trim()
  if (bio.bio.trim()) compact.b = bio.bio.trim()

  // Uploaded raster photos are omitted from URL hashes to keep links short and QR-friendly.
  const effectiveAvatarMode: BioAvatarMode = bio.avatarMode === 'upload' ? 'initials' : bio.avatarMode
  if (effectiveAvatarMode !== 'initials') compact.am = effectiveAvatarMode
  if (effectiveAvatarMode === 'emoji' && bio.avatarEmoji.trim()) compact.ae = bio.avatarEmoji.trim()
  if (effectiveAvatarMode === 'url' && bio.avatarUrl.trim()) compact.au = bio.avatarUrl.trim()

  if (bio.theme !== 'indigo') compact.t = bio.theme
  if (bio.accentColor && bio.accentColor !== getThemeMeta(bio.theme).defaultAccent) {
    compact.ac = bio.accentColor
  }
  if (bio.buttonStyle !== 'pill') compact.bs = bio.buttonStyle

  const activeLinks = bio.links.filter((l) => l.enabled && l.title.trim() && sanitizeSafeUrl(l.url))
  if (activeLinks.length > 0) {
    compact.l = activeLinks.map((l) => [
      l.title.trim(),
      sanitizeSafeUrl(l.url),
      l.subtitle.trim(),
      l.icon,
      l.featured ? 1 : 0,
    ])
  }

  const cleanSocials: BioSocialLinks = {}
  for (const [k, val] of Object.entries(bio.socials) as [BioSocialKey, string | undefined][]) {
    if (val && val.trim()) cleanSocials[k] = val.trim()
  }
  if (Object.keys(cleanSocials).length > 0) compact.s = cleanSocials

  if (bio.showSaveContact) {
    compact.sc = 1
    if (bio.contactEmail.trim()) compact.ce = bio.contactEmail.trim()
    if (bio.contactPhone.trim()) compact.cp = bio.contactPhone.trim()
    if (bio.contactOrg.trim()) compact.co = bio.contactOrg.trim()
  }

  const json = JSON.stringify(compact)
  const bytes = new TextEncoder().encode(json)
  return `${BIO_HASH_PREFIX}${toBase64Url(bytes)}`
}

export function decodeBioFromHash(hash: string): LinkBioData | null {
  if (!hash || !hash.startsWith(BIO_HASH_PREFIX)) return null
  const token = hash.slice(BIO_HASH_PREFIX.length).trim()
  if (!token) return null

  try {
    const bytes = fromBase64Url(token)
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as CompactBioPayload
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return null

    const theme: BioThemeId = typeof parsed.t === 'string' && VALID_THEMES.has(parsed.t) ? (parsed.t as BioThemeId) : 'indigo'
    const themeMeta = getThemeMeta(theme)
    const buttonStyle: BioButtonStyle =
      typeof parsed.bs === 'string' && VALID_BTN_STYLES.has(parsed.bs) ? (parsed.bs as BioButtonStyle) : 'pill'
    const avatarMode: BioAvatarMode =
      parsed.am === 'emoji' || parsed.am === 'url' || parsed.am === 'initials' ? parsed.am : 'initials'

    const links: BioLinkItem[] = Array.isArray(parsed.l)
      ? parsed.l
          .filter((item) => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string')
          .map((item, idx) => ({
            id: `bio-link-${idx + 1}`,
            title: item[0],
            url: sanitizeSafeUrl(item[1]),
            subtitle: typeof item[2] === 'string' ? item[2] : '',
            icon: typeof item[3] === 'string' && VALID_ICONS.has(item[3]) ? (item[3] as BioLinkIcon) : 'link',
            featured: item[4] === 1,
            enabled: true,
          }))
          .filter((item) => item.url !== '')
      : []

    return {
      ...DEFAULT_LINK_BIO,
      displayName: typeof parsed.n === 'string' ? parsed.n : '',
      handle: typeof parsed.h === 'string' ? parsed.h : '',
      headline: typeof parsed.hl === 'string' ? parsed.hl : '',
      bio: typeof parsed.b === 'string' ? parsed.b : '',
      avatarMode,
      avatarEmoji: typeof parsed.ae === 'string' ? parsed.ae : '✨',
      avatarUrl: typeof parsed.au === 'string' ? sanitizeSafeUrl(parsed.au) : '',
      avatarUpload: null,
      theme,
      accentColor: typeof parsed.ac === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.ac) ? parsed.ac : themeMeta.defaultAccent,
      buttonStyle,
      links,
      socials: parsed.s && typeof parsed.s === 'object' ? parsed.s : {},
      showSaveContact: parsed.sc === 1,
      contactEmail: typeof parsed.ce === 'string' ? parsed.ce : '',
      contactPhone: typeof parsed.cp === 'string' ? parsed.cp : '',
      contactOrg: typeof parsed.co === 'string' ? parsed.co : '',
      customHostedUrl: '',
    }
  } catch {
    return null
  }
}

export function buildBioShareUrl(bio: LinkBioData, originAndPath: string): string {
  const base = originAndPath.split('#')[0]
  return `${base}${encodeBioToHash(bio)}`
}

export function hasBioContent(bio: LinkBioData): boolean {
  const hasLinks = bio.links.some((l) => l.enabled && l.title.trim() && sanitizeSafeUrl(l.url))
  const hasSocials = Object.entries(bio.socials).some(([k, v]) => v && resolveSocialUrl(k as BioSocialKey, v))
  return Boolean(bio.displayName.trim() || bio.handle.trim() || hasLinks || hasSocials)
}

/* ---------- Standalone HTML Exporter ---------- */

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const LINK_ICON_PATHS: Record<BioLinkIcon, string> = {
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  shop: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18M16 10a4 4 0 0 1-8 0"/>',
  video: '<rect x="2" y="6" width="14" height="12" rx="2"/><path d="m22 8-6 4 6 4V8Z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 7L2 7"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/>',
}

/**
 * Generates a self-contained, zero-dependency responsive HTML page ready to drop onto any static host.
 */
export function buildBioStandaloneHtml(bio: LinkBioData): string {
  const theme = getThemeMeta(bio.theme)
  const accent = /^#[0-9a-fA-F]{6}$/.test(bio.accentColor) ? bio.accentColor : theme.defaultAccent
  const radius = bio.buttonStyle === 'pill' ? '9999px' : bio.buttonStyle === 'rounded' ? '14px' : '4px'
  const displayName = bio.displayName.trim() || 'My Links'
  const handle = bio.handle.trim()
  const title = handle ? `${displayName} (${handle})` : displayName

  const avatarSrc =
    bio.avatarMode === 'upload' && bio.avatarUpload
      ? bio.avatarUpload
      : bio.avatarMode === 'url' && sanitizeSafeUrl(bio.avatarUrl)
        ? sanitizeSafeUrl(bio.avatarUrl)
        : ''

  const avatarHtml = avatarSrc
    ? `<img class="avatar-img" src="${escapeHtml(avatarSrc)}" alt="${escapeHtml(displayName)}" />`
    : bio.avatarMode === 'emoji' && bio.avatarEmoji.trim()
      ? `<div class="avatar-badge">${escapeHtml(bio.avatarEmoji.trim())}</div>`
      : `<div class="avatar-badge">${escapeHtml(getBioInitials(displayName))}</div>`

  const enabledLinks = bio.links.filter((l) => l.enabled && l.title.trim() && sanitizeSafeUrl(l.url))
  const linksHtml = enabledLinks
    .map((l) => {
      const safeUrl = sanitizeSafeUrl(l.url)
      const iconPaths = LINK_ICON_PATHS[l.icon] ?? LINK_ICON_PATHS.link
      return `<a class="link-card${l.featured ? ' featured' : ''}" href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">
        <span class="link-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${iconPaths}</svg>
        </span>
        <span class="link-text">
          <span class="link-title">${escapeHtml(l.title.trim())}</span>
          ${l.subtitle.trim() ? `<span class="link-sub">${escapeHtml(l.subtitle.trim())}</span>` : ''}
        </span>
        <span class="link-arrow" aria-hidden="true">↗</span>
      </a>`
    })
    .join('\n')

  const socialEntries = (Object.entries(bio.socials) as [BioSocialKey, string | undefined][])
    .map(([key, val]) => ({ key, url: val ? resolveSocialUrl(key, val) : '' }))
    .filter((item) => item.url !== '')

  const socialHtml =
    socialEntries.length > 0
      ? `<div class="socials">${socialEntries
          .map(
            (s) =>
              `<a class="social-pill" href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.key.toUpperCase())}</a>`,
          )
          .join('')}</div>`
      : ''

  const vcard = bio.showSaveContact ? buildBioVcardString(bio) : ''
  const vcardButtonHtml = vcard
    ? `<button type="button" class="save-contact" onclick="downloadVcf()">Save Contact (.vcf)</button>
      <script>
        function downloadVcf() {
          var vcf = ${JSON.stringify(vcard)};
          var blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' });
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = ${JSON.stringify(`${(bio.handle || bio.displayName || 'contact').replace(/[^a-z0-9_-]+/gi, '-').toLowerCase()}.vcf`)};
          document.body.appendChild(a);
          a.click();
          a.remove();
        }
      </script>`
    : ''

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(bio.bio.trim() || bio.headline.trim() || title)}" />
  <style>
    :root {
      --bg: ${theme.bgCss};
      --card-bg: ${theme.cardBg};
      --card-text: ${theme.cardText};
      --card-border: ${theme.cardBorder};
      --page-text: ${theme.pageText};
      --muted-text: ${theme.mutedText};
      --accent: ${accent};
      --accent-text: ${theme.accentText};
      --radius: ${radius};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--page-text);
      display: flex;
      justify-content: center;
      padding: 40px 18px 56px;
    }
    .wrap { width: 100%; max-width: 480px; text-align: center; }
    .avatar-img, .avatar-badge {
      width: 92px; height: 92px; border-radius: 9999px; margin: 0 auto 14px;
      display: flex; align-items: center; justify-content: center;
      border: 3px solid var(--card-border);
      object-fit: cover;
    }
    .avatar-badge {
      background: var(--accent); color: var(--accent-text);
      font-size: 30px; font-weight: 800;
    }
    h1 { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 800; }
    .handle { margin: 4px 0 0; font-size: 14px; font-weight: 600; color: var(--muted-text); }
    .headline { margin: 8px 0 0; font-size: 15px; font-weight: 600; }
    .bio { margin: 10px auto 0; font-size: 14px; line-height: 1.55; color: var(--muted-text); max-width: 400px; }
    .save-contact {
      margin-top: 16px; border: 0; cursor: pointer;
      background: var(--accent); color: var(--accent-text);
      padding: 10px 20px; border-radius: 9999px;
      font-size: 13px; font-weight: 700;
    }
    .socials {
      display: flex; flex-wrap: wrap; justify-content: center; gap: 8px;
      margin-top: 18px;
    }
    .social-pill {
      text-decoration: none; font-size: 11px; font-weight: 700; letter-spacing: 0.04em;
      padding: 6px 12px; border-radius: 9999px;
      background: var(--card-bg); color: var(--card-text); border: 1px solid var(--card-border);
    }
    .links { display: flex; flex-direction: column; gap: 12px; margin-top: 24px; text-align: left; }
    .link-card {
      display: flex; align-items: center; gap: 12px;
      padding: 14px 16px; text-decoration: none;
      background: var(--card-bg); color: var(--card-text);
      border: 1px solid var(--card-border); border-radius: var(--radius);
      transition: transform 0.14s ease, border-color 0.14s ease;
    }
    .link-card:hover { transform: translateY(-2px); border-color: var(--accent); }
    .link-card.featured { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
    .link-icon {
      width: 38px; height: 38px; border-radius: 10px; flex-shrink: 0;
      display: flex; align-items: center; justify-content: center;
      background: rgba(127, 127, 127, 0.12);
    }
    .link-card.featured .link-icon { background: rgba(255, 255, 255, 0.2); }
    .link-text { flex: 1; min-width: 0; }
    .link-title { display: block; font-size: 15px; font-weight: 700; line-height: 1.3; }
    .link-sub { display: block; font-size: 12px; opacity: 0.78; margin-top: 2px; }
    .link-arrow { font-size: 15px; font-weight: 700; opacity: 0.7; }
    footer { margin-top: 34px; font-size: 12px; color: var(--muted-text); }
  </style>
</head>
<body>
  <main class="wrap">
    ${avatarHtml}
    <h1>${escapeHtml(displayName)}</h1>
    ${handle ? `<p class="handle">${escapeHtml(handle)}</p>` : ''}
    ${bio.headline.trim() ? `<p class="headline">${escapeHtml(bio.headline.trim())}</p>` : ''}
    ${bio.bio.trim() ? `<p class="bio">${escapeHtml(bio.bio.trim())}</p>` : ''}
    ${vcardButtonHtml}
    ${socialHtml}
    <div class="links">
      ${linksHtml}
    </div>
    ${bio.hideBranding ? '' : '<footer><a href="/" style="color:inherit;text-decoration:none;font-weight:600;opacity:.85">Powered by Quadra</a></footer>'}
  </main>
</body>
</html>`
}

export function loadBioDraft(): LinkBioData | null {
  try {
    const raw = window.localStorage.getItem(BIO_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const theme: BioThemeId =
      typeof parsed.theme === 'string' && VALID_THEMES.has(parsed.theme) ? (parsed.theme as BioThemeId) : 'indigo'
    const buttonStyle: BioButtonStyle =
      typeof parsed.buttonStyle === 'string' && VALID_BTN_STYLES.has(parsed.buttonStyle)
        ? (parsed.buttonStyle as BioButtonStyle)
        : 'pill'
    const links: BioLinkItem[] = Array.isArray(parsed.links)
      ? parsed.links.map((item: Partial<BioLinkItem>, i: number) => ({
          id: typeof item.id === 'string' ? item.id : `link-${i + 1}`,
          title: typeof item.title === 'string' ? item.title : '',
          url: typeof item.url === 'string' ? item.url : '',
          subtitle: typeof item.subtitle === 'string' ? item.subtitle : '',
          icon: typeof item.icon === 'string' && VALID_ICONS.has(item.icon) ? (item.icon as BioLinkIcon) : 'link',
          featured: Boolean(item.featured),
          enabled: item.enabled !== false,
        }))
      : DEFAULT_LINK_BIO.links

    return {
      ...DEFAULT_LINK_BIO,
      ...parsed,
      theme,
      buttonStyle,
      links,
      socials: parsed.socials && typeof parsed.socials === 'object' ? parsed.socials : {},
    }
  } catch {
    return null
  }
}

export function saveBioDraft(bio: LinkBioData): void {
  try {
    window.localStorage.setItem(BIO_DRAFT_KEY, JSON.stringify(bio))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface PublishedBioRecord {
  slug: string
  editToken: string
  url: string
}

const BIO_PUBLISHED_KEY = 'quadra:bio:published:v1'

export function suggestBioSlug(bio: LinkBioData): string {
  const base = (bio.handle || bio.displayName || '').trim().toLowerCase().replace(/^@+/, '')
  return base.replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 40)
}

export function loadPublishedBio(): PublishedBioRecord | null {
  try {
    const raw = window.localStorage.getItem(BIO_PUBLISHED_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PublishedBioRecord>
    if (typeof parsed.slug === 'string' && typeof parsed.editToken === 'string' && typeof parsed.url === 'string') {
      return { slug: parsed.slug, editToken: parsed.editToken, url: parsed.url }
    }
    return null
  } catch {
    return null
  }
}

export function savePublishedBio(record: PublishedBioRecord): void {
  try {
    window.localStorage.setItem(BIO_PUBLISHED_KEY, JSON.stringify(record))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearPublishedBio(): void {
  try {
    window.localStorage.removeItem(BIO_PUBLISHED_KEY)
  } catch {
    // Ignore
  }
}
