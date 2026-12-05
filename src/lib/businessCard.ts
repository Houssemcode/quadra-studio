/**
 * Business card data model, templates, QR payload integration, and vector SVG renderer.
 * Pure functions only (no DOM) so layouts and exports can be unit-tested in Node.
 */

import { buildPayload, normalizeUrl } from './payload'
import type { PayloadResult } from './payload'

export type CardTemplateId = 'minimal' | 'midnight' | 'split' | 'gradient' | 'swiss' | 'warm'
export type CardOrientation = 'horizontal' | 'vertical'
export type CardQrMode = 'vcard' | 'linkbio' | 'url' | 'hosted'

export interface BusinessCardData {
  fullName: string
  jobTitle: string
  company: string
  tagline: string
  email: string
  phone: string
  website: string
  location: string
  logo: string | null
  template: CardTemplateId
  orientation: CardOrientation
  accentColor: string
  accentColor2: string
  bgColor: string
  textColor: string
  roundedCorners: boolean
  showQrOnFront: boolean
  showQrOnBack: boolean
  qrMode: CardQrMode
  customQrUrl: string
  backHeadline: string
  backSubtext: string
}

export interface CardTemplateMeta {
  id: CardTemplateId
  name: string
  description: string
  accentColor: string
  accentColor2: string
  bgColor: string
  textColor: string
}

export const CARD_TEMPLATES: CardTemplateMeta[] = [
  {
    id: 'minimal',
    name: 'Minimal Studio',
    description: 'Clean white paper with crisp typographic hierarchy',
    accentColor: '#3b33f5',
    accentColor2: '#635bff',
    bgColor: '#ffffff',
    textColor: '#111426',
  },
  {
    id: 'midnight',
    name: 'Midnight Exec',
    description: 'Deep obsidian card with luminous accent stripe',
    accentColor: '#635bff',
    accentColor2: '#22d3ee',
    bgColor: '#0f1322',
    textColor: '#f8fafc',
  },
  {
    id: 'split',
    name: 'Split Brand',
    description: 'Bold brand color panel paired with clean contact info',
    accentColor: '#0f5132',
    accentColor2: '#16a34a',
    bgColor: '#ffffff',
    textColor: '#111426',
  },
  {
    id: 'gradient',
    name: 'Aurora Gradient',
    description: 'Vibrant modern gradient surface with soft depth',
    accentColor: '#4338ca',
    accentColor2: '#ec4899',
    bgColor: '#1e1b4b',
    textColor: '#ffffff',
  },
  {
    id: 'swiss',
    name: 'Swiss Grid',
    description: 'Architectural grid lines and print-shop precision',
    accentColor: '#dc2626',
    accentColor2: '#111426',
    bgColor: '#f8fafc',
    textColor: '#0f172a',
  },
  {
    id: 'warm',
    name: 'Warm Paper',
    description: 'Soft ivory cotton stock with refined editorial contrast',
    accentColor: '#9a3412',
    accentColor2: '#d97706',
    bgColor: '#fdf8f3',
    textColor: '#29201b',
  },
]

export const DEFAULT_BUSINESS_CARD: BusinessCardData = {
  fullName: '',
  jobTitle: '',
  company: '',
  tagline: '',
  email: '',
  phone: '',
  website: '',
  location: '',
  logo: null,
  template: 'minimal',
  orientation: 'horizontal',
  accentColor: '#3b33f5',
  accentColor2: '#635bff',
  bgColor: '#ffffff',
  textColor: '#111426',
  roundedCorners: true,
  showQrOnFront: true,
  showQrOnBack: true,
  qrMode: 'vcard',
  customQrUrl: '',
  backHeadline: 'Scan to connect',
  backSubtext: 'Save contact details instantly',
}

export const SAMPLE_BUSINESS_CARD: BusinessCardData = {
  fullName: 'Houssem Eddine Saifi',
  jobTitle: 'Product Engineer & Designer',
  company: 'Quadra Studio',
  tagline: 'Client-side tools crafted for speed and privacy',
  email: 'hello@quadra.studio',
  phone: '+213 555 01 23 45',
  website: 'github.com/Houssemcode',
  location: 'Algiers · Remote',
  logo: null,
  template: 'swiss',
  orientation: 'horizontal',
  accentColor: '#3b33f5',
  accentColor2: '#06b6d4',
  bgColor: '#ffffff',
  textColor: '#111426',
  roundedCorners: true,
  showQrOnFront: true,
  showQrOnBack: true,
  qrMode: 'vcard',
  customQrUrl: '',
  backHeadline: 'Scan to save contact',
  backSubtext: 'Instant vCard · Works offline',
}

const CARD_DRAFT_KEY = 'quadra:card:v1'
const VALID_TEMPLATES = new Set<string>(CARD_TEMPLATES.map((t) => t.id))

export function cardDimensions(orientation: CardOrientation): { width: number; height: number } {
  return orientation === 'vertical' ? { width: 600, height: 1050 } : { width: 1050, height: 600 }
}

export function getCardInitials(fullName: string, company: string): string {
  const source = fullName.trim() || company.trim()
  if (!source) return 'Q'
  const words = source.split(/\s+/).filter(Boolean)
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return `${words[0][0] ?? ''}${words[words.length - 1][0] ?? ''}`.toUpperCase()
}

export function splitFullName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return { firstName: '', lastName: '' }
  if (parts.length === 1) return { firstName: parts[0], lastName: '' }
  return {
    firstName: parts.slice(0, -1).join(' '),
    lastName: parts[parts.length - 1],
  }
}

export function buildCardQrPayload(
  card: BusinessCardData,
  linkBioUrl = '',
  hostedCardUrl = '',
): PayloadResult {
  if (card.qrMode === 'hosted') {
    const target = hostedCardUrl.trim()
    if (!target) {
      return { value: '', problem: 'Publish this business card to /c/<slug> first, or choose vCard / URL.' }
    }
    return { value: target, problem: null }
  }

  if (card.qrMode === 'linkbio') {
    const target = linkBioUrl.trim()
    if (!target) {
      return { value: '', problem: 'Add a profile name or links in Link-in-Bio first, or switch QR mode.' }
    }
    return { value: target, problem: null }
  }

  if (card.qrMode === 'url') {
    const raw = card.customQrUrl.trim() || card.website.trim()
    return buildPayload('url', { url: raw })
  }

  const { firstName, lastName } = splitFullName(card.fullName)
  return buildPayload('vcard', {
    firstName,
    lastName,
    organization: card.company,
    jobTitle: card.jobTitle,
    mobile: card.phone,
    workPhone: '',
    email: card.email,
    website: card.website,
    street: '',
    city: card.location,
    region: '',
    postalCode: '',
    country: '',
    note: card.tagline,
  })
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Truncate single-line text to stay cleanly inside card bounds. */
function fitText(str: string, maxChars: number): string {
  const clean = str.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return true
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
  return lum > 0.55
}

/**
 * Wraps an exported SVG string from qr-code-styling inside a positioned nested `<svg>`
 * so the business card stays 100% vector.
 */
export function embedSvgFragment(rawSvg: string, x: number, y: number, size: number): string {
  const cleaned = rawSvg.replace(/<\?xml[^>]*\?>/gi, '').trim()
  const openTagMatch = /^<svg\b([^>]*)>/i.exec(cleaned)
  if (!openTagMatch) return ''
  const attrs = openTagMatch[1]
  const viewBoxMatch = /viewBox=["']([^"']+)["']/i.exec(attrs)
  const widthMatch = /width=["'](\d+(?:\.\d+)?)["']/i.exec(attrs)
  const heightMatch = /height=["'](\d+(?:\.\d+)?)["']/i.exec(attrs)
  const vb = viewBoxMatch ? viewBoxMatch[1] : `0 0 ${widthMatch?.[1] ?? '256'} ${heightMatch?.[1] ?? '256'}`
  const inner = cleaned.slice(openTagMatch[0].length).replace(/<\/svg>\s*$/i, '')
  return `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${escapeXml(vb)}" overflow="hidden">${inner}</svg>`
}

function renderQrBox(
  qrSvgMarkup: string | null,
  x: number,
  y: number,
  size: number,
  radius: number,
  borderColor: string,
): string {
  const pad = Math.round(size * 0.07)
  const innerSize = size - pad * 2
  const plate = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${radius}" fill="#ffffff" stroke="${escapeXml(borderColor)}" stroke-opacity="0.18" stroke-width="2"/>`

  if (!qrSvgMarkup) {
    return `${plate}<rect x="${x + pad}" y="${y + pad}" width="${innerSize}" height="${innerSize}" rx="${Math.max(4, radius - 4)}" fill="none" stroke="${escapeXml(borderColor)}" stroke-opacity="0.25" stroke-dasharray="8 8" stroke-width="2"/><text x="${x + size / 2}" y="${y + size / 2 + 5}" text-anchor="middle" fill="${escapeXml(borderColor)}" fill-opacity="0.5" font-family="Figtree Variable, ui-sans-serif, system-ui, sans-serif" font-size="16" font-weight="600">QR PREVIEW</text>`
  }

  return `${plate}${embedSvgFragment(qrSvgMarkup, x + pad, y + pad, innerSize)}`
}

function renderLogoOrMonogram(
  card: BusinessCardData,
  x: number,
  y: number,
  size: number,
  bgFill: string,
  fgFill: string,
): string {
  const rx = Math.round(size * 0.24)
  if (card.logo) {
    return `<g><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="#ffffff" stroke="${escapeXml(fgFill)}" stroke-opacity="0.14" stroke-width="2"/><clipPath id="card-logo-clip-${x}-${y}"><rect x="${x + 4}" y="${y + 4}" width="${size - 8}" height="${size - 8}" rx="${Math.max(4, rx - 4)}"/></clipPath><image href="${escapeXml(card.logo)}" x="${x + 4}" y="${y + 4}" width="${size - 8}" height="${size - 8}" preserveAspectRatio="xMidYMid meet" clip-path="url(#card-logo-clip-${x}-${y})"/></g>`
  }

  const initials = escapeXml(getCardInitials(card.fullName, card.company))
  const fontSize = Math.round(size * 0.42)
  return `<g><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="${escapeXml(bgFill)}"/><text x="${x + size / 2}" y="${y + size / 2 + fontSize * 0.35}" text-anchor="middle" fill="${escapeXml(fgFill)}" font-family="Bricolage Grotesque Variable, ui-sans-serif, system-ui, sans-serif" font-size="${fontSize}" font-weight="700" letter-spacing="0.02em">${initials}</text></g>`
}

function contactRowsOf(card: BusinessCardData): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  if (card.phone.trim()) rows.push({ label: 'TEL', value: card.phone.trim() })
  if (card.email.trim()) rows.push({ label: 'MAIL', value: card.email.trim() })
  if (card.website.trim()) {
    rows.push({
      label: 'WEB',
      value: normalizeUrl(card.website.trim()).replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
    })
  }
  if (card.location.trim()) rows.push({ label: 'LOC', value: card.location.trim() })
  return rows
}

/**
 * Generates a print-ready, self-contained vector SVG for either the front or back of the business card.
 */
export function buildCardSvgString(
  side: 'front' | 'back',
  card: BusinessCardData,
  qrSvgMarkup: string | null,
): string {
  const { width: w, height: h } = cardDimensions(card.orientation)
  const isVertical = card.orientation === 'vertical'
  const cornerR = card.roundedCorners ? 28 : 0
  const accent = card.accentColor || '#3b33f5'
  const accent2 = card.accentColor2 || accent
  const isGradientCard = card.template === 'gradient'
  const bg = card.bgColor || '#ffffff'
  const fg = isGradientCard ? '#ffffff' : card.textColor || '#111426'
  const accentContrast = isLightHex(accent) ? '#111426' : '#ffffff'
  const displayFont = 'Bricolage Grotesque Variable, ui-sans-serif, system-ui, sans-serif'
  const sansFont = 'Figtree Variable, ui-sans-serif, system-ui, sans-serif'
  const monoFont = 'ui-monospace, SFMono-Regular, Menlo, monospace'

  const name = fitText(card.fullName || 'Your Name', isVertical ? 24 : 30)
  const role = fitText(card.jobTitle || 'Role or Title', isVertical ? 32 : 40)
  const company = fitText(card.company || 'Company Name', isVertical ? 26 : 32)
  const tagline = fitText(card.tagline, isVertical ? 44 : 56)
  const rows = contactRowsOf(card)

  const defs = `<defs>
    <clipPath id="card-bounds"><rect x="0" y="0" width="${w}" height="${h}" rx="${cornerR}"/></clipPath>
    <linearGradient id="card-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${escapeXml(accent)}"/>
      <stop offset="100%" stop-color="${escapeXml(accent2)}"/>
    </linearGradient>
    <linearGradient id="card-accent-line" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${escapeXml(accent)}"/>
      <stop offset="100%" stop-color="${escapeXml(accent2)}"/>
    </linearGradient>
  </defs>`

  const parts: string[] = []

  // Background layer per template
  if (isGradientCard) {
    parts.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="url(#card-grad)"/>`)
    parts.push(`<circle cx="${w * 0.88}" cy="${h * 0.14}" r="${Math.round(w * 0.24)}" fill="#ffffff" fill-opacity="0.08"/>`)
    parts.push(`<circle cx="${w * 0.12}" cy="${h * 0.92}" r="${Math.round(w * 0.2)}" fill="#ffffff" fill-opacity="0.06"/>`)
  } else {
    parts.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${escapeXml(bg)}"/>`)
  }

  if (card.template === 'swiss') {
    const step = 60
    for (let gx = step; gx < w; gx += step) {
      parts.push(`<line x1="${gx}" y1="0" x2="${gx}" y2="${h}" stroke="${escapeXml(fg)}" stroke-opacity="0.05" stroke-width="1"/>`)
    }
    for (let gy = step; gy < h; gy += step) {
      parts.push(`<line x1="0" y1="${gy}" x2="${w}" y2="${gy}" stroke="${escapeXml(fg)}" stroke-opacity="0.05" stroke-width="1"/>`)
    }
    parts.push(`<rect x="0" y="0" width="${w}" height="12" fill="${escapeXml(accent)}"/>`)
  } else if (card.template === 'minimal') {
    parts.push(`<rect x="0" y="0" width="${w}" height="10" fill="url(#card-accent-line)"/>`)
  } else if (card.template === 'midnight') {
    parts.push(`<rect x="0" y="0" width="14" height="${h}" fill="url(#card-grad)"/>`)
    parts.push(`<circle cx="${w - 80}" cy="80" r="180" fill="${escapeXml(accent)}" fill-opacity="0.12"/>`)
  } else if (card.template === 'warm') {
    parts.push(`<rect x="20" y="20" width="${w - 40}" height="${h - 40}" rx="${Math.max(0, cornerR - 10)}" fill="none" stroke="${escapeXml(accent)}" stroke-opacity="0.28" stroke-width="2"/>`)
  }

  if (side === 'back') {
    const headline = fitText(card.backHeadline || 'Scan to connect', 36)
    const subtext = fitText(card.backSubtext || company, 48)
    const showBackQr = card.showQrOnBack

    if (card.template === 'split') {
      parts.push(`<rect x="0" y="0" width="${w}" height="${h}" fill="${escapeXml(accent)}"/>`)
      parts.push(`<circle cx="${w / 2}" cy="${h / 2}" r="${Math.round(Math.min(w, h) * 0.44)}" fill="#ffffff" fill-opacity="0.07"/>`)
    }

    const backFg = card.template === 'split' ? accentContrast : fg
    const qrSize = isVertical ? 280 : 250
    const logoSize = 82

    if (showBackQr) {
      const qrX = Math.round((w - qrSize) / 2)
      const qrY = isVertical ? Math.round(h * 0.31) : Math.round(h * 0.21)
      parts.push(renderQrBox(qrSvgMarkup, qrX, qrY, qrSize, 20, backFg))

      // Top company pill / logo
      parts.push(
        `<text x="${w / 2}" y="${qrY - 38}" text-anchor="middle" fill="${escapeXml(backFg)}" fill-opacity="0.85" font-family="${displayFont}" font-size="28" font-weight="700" letter-spacing="0.04em">${escapeXml(company.toUpperCase())}</text>`,
      )
      parts.push(
        `<text x="${w / 2}" y="${qrY + qrSize + 54}" text-anchor="middle" fill="${escapeXml(backFg)}" font-family="${displayFont}" font-size="30" font-weight="700">${escapeXml(headline)}</text>`,
      )
      if (subtext) {
        parts.push(
          `<text x="${w / 2}" y="${qrY + qrSize + 92}" text-anchor="middle" fill="${escapeXml(backFg)}" fill-opacity="0.72" font-family="${sansFont}" font-size="21" font-weight="500">${escapeXml(subtext)}</text>`,
        )
      }
    } else {
      const logoX = Math.round((w - logoSize) / 2)
      const logoY = Math.round(h * 0.3)
      parts.push(
        renderLogoOrMonogram(
          card,
          logoX,
          logoY,
          logoSize,
          card.template === 'split' ? '#ffffff' : accent,
          card.template === 'split' ? accent : accentContrast,
        ),
      )
      parts.push(
        `<text x="${w / 2}" y="${logoY + logoSize + 56}" text-anchor="middle" fill="${escapeXml(backFg)}" font-family="${displayFont}" font-size="38" font-weight="700">${escapeXml(company)}</text>`,
      )
      if (tagline || subtext) {
        parts.push(
          `<text x="${w / 2}" y="${logoY + logoSize + 96}" text-anchor="middle" fill="${escapeXml(backFg)}" fill-opacity="0.75" font-family="${sansFont}" font-size="22" font-weight="500">${escapeXml(tagline || subtext)}</text>`,
        )
      }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<g clip-path="url(#card-bounds)">${parts.join('')}</g></svg>`
  }

  // FRONT SIDE
  if (card.template === 'split' && !isVertical) {
    const splitW = 350
    parts.push(`<rect x="0" y="0" width="${splitW}" height="${h}" fill="${escapeXml(accent)}"/>`)
    parts.push(renderLogoOrMonogram(card, 54, 62, 84, '#ffffff', accent))
    parts.push(
      `<text x="54" y="218" fill="${escapeXml(accentContrast)}" font-family="${displayFont}" font-size="34" font-weight="700">${escapeXml(fitText(company, 18))}</text>`,
    )
    if (tagline) {
      parts.push(
        `<text x="54" y="260" fill="${escapeXml(accentContrast)}" fill-opacity="0.82" font-family="${sansFont}" font-size="19" font-weight="500">${escapeXml(fitText(tagline, 30))}</text>`,
      )
    }
    if (card.showQrOnFront) {
      parts.push(renderQrBox(qrSvgMarkup, 54, h - 224, 170, 16, accentContrast))
    }

    // Right panel: person + contacts
    const rx = splitW + 58
    parts.push(
      `<text x="${rx}" y="128" fill="${escapeXml(fg)}" font-family="${displayFont}" font-size="44" font-weight="700">${escapeXml(name)}</text>`,
    )
    parts.push(
      `<text x="${rx}" y="174" fill="${escapeXml(accent)}" font-family="${sansFont}" font-size="24" font-weight="600">${escapeXml(role)}</text>`,
    )
    parts.push(`<line x1="${rx}" y1="212" x2="${w - 58}" y2="212" stroke="${escapeXml(fg)}" stroke-opacity="0.14" stroke-width="2"/>`)

    rows.slice(0, 4).forEach((row, idx) => {
      const ry = 272 + idx * 62
      parts.push(
        `<text x="${rx}" y="${ry}" fill="${escapeXml(accent)}" font-family="${monoFont}" font-size="16" font-weight="700">${escapeXml(row.label)}</text>`,
      )
      parts.push(
        `<text x="${rx + 74}" y="${ry}" fill="${escapeXml(fg)}" font-family="${sansFont}" font-size="23" font-weight="500">${escapeXml(fitText(row.value, 34))}</text>`,
      )
    })

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<g clip-path="url(#card-bounds)">${parts.join('')}</g></svg>`
  }

  if (card.template === 'split' && isVertical) {
    const splitH = 330
    parts.push(`<rect x="0" y="0" width="${w}" height="${splitH}" fill="${escapeXml(accent)}"/>`)
    parts.push(renderLogoOrMonogram(card, 48, 52, 78, '#ffffff', accent))
    parts.push(
      `<text x="48" y="198" fill="${escapeXml(accentContrast)}" font-family="${displayFont}" font-size="36" font-weight="700">${escapeXml(company)}</text>`,
    )
    if (tagline) {
      parts.push(
        `<text x="48" y="238" fill="${escapeXml(accentContrast)}" fill-opacity="0.84" font-family="${sansFont}" font-size="20" font-weight="500">${escapeXml(fitText(tagline, 38))}</text>`,
      )
    }

    const bodyY = splitH + 74
    parts.push(
      `<text x="48" y="${bodyY}" fill="${escapeXml(fg)}" font-family="${displayFont}" font-size="40" font-weight="700">${escapeXml(name)}</text>`,
    )
    parts.push(
      `<text x="48" y="${bodyY + 42}" fill="${escapeXml(accent)}" font-family="${sansFont}" font-size="23" font-weight="600">${escapeXml(role)}</text>`,
    )
    rows.slice(0, 4).forEach((row, idx) => {
      const ry = bodyY + 114 + idx * 54
      parts.push(
        `<text x="48" y="${ry}" fill="${escapeXml(accent)}" font-family="${monoFont}" font-size="16" font-weight="700">${escapeXml(row.label)}</text>`,
      )
      parts.push(
        `<text x="116" y="${ry}" fill="${escapeXml(fg)}" font-family="${sansFont}" font-size="22" font-weight="500">${escapeXml(fitText(row.value, 32))}</text>`,
      )
    })

    if (card.showQrOnFront) {
      parts.push(renderQrBox(qrSvgMarkup, w - 228, h - 228, 180, 18, fg))
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<g clip-path="url(#card-bounds)">${parts.join('')}</g></svg>`
  }

  // Standard Horizontal Front Layout (minimal, midnight, gradient, swiss, warm)
  if (!isVertical) {
    const padX = 64
    const logoSize = 72
    const badgeBg = isGradientCard ? '#ffffff' : accent
    const badgeFg = isGradientCard ? accent : accentContrast

    parts.push(renderLogoOrMonogram(card, padX, 58, logoSize, badgeBg, badgeFg))
    parts.push(
      `<text x="${padX + logoSize + 22}" y="90" fill="${escapeXml(fg)}" font-family="${displayFont}" font-size="27" font-weight="700">${escapeXml(company)}</text>`,
    )
    if (tagline) {
      parts.push(
        `<text x="${padX + logoSize + 22}" y="122" fill="${escapeXml(fg)}" fill-opacity="0.68" font-family="${sansFont}" font-size="18" font-weight="500">${escapeXml(fitText(tagline, 42))}</text>`,
      )
    }

    const qrSize = 188
    const qrX = w - padX - qrSize
    const qrY = h - 56 - qrSize
    if (card.showQrOnFront) {
      parts.push(renderQrBox(qrSvgMarkup, qrX, qrY, qrSize, 18, fg))
    }

    // Name & title block
    const textMaxChars = card.showQrOnFront ? 24 : 34
    parts.push(
      `<text x="${padX}" y="254" fill="${escapeXml(fg)}" font-family="${displayFont}" font-size="46" font-weight="700">${escapeXml(fitText(card.fullName || 'Your Name', textMaxChars))}</text>`,
    )
    const roleColor = isGradientCard ? '#ffffff' : accent
    parts.push(
      `<text x="${padX}" y="298" fill="${escapeXml(roleColor)}" fill-opacity="${isGradientCard ? '0.88' : '1'}" font-family="${sansFont}" font-size="24" font-weight="600">${escapeXml(fitText(card.jobTitle || 'Role or Title', textMaxChars + 8))}</text>`,
    )

    // Contact details bottom-left
    const contactCount = Math.min(rows.length, 4)
    const startY = h - 58 - (Math.max(1, contactCount) - 1) * 40
    rows.slice(0, 4).forEach((row, idx) => {
      const ry = startY + idx * 40
      parts.push(
        `<text x="${padX}" y="${ry}" fill="${escapeXml(isGradientCard ? '#ffffff' : accent)}" fill-opacity="${isGradientCard ? '0.75' : '1'}" font-family="${monoFont}" font-size="15" font-weight="700">${escapeXml(row.label)}</text>`,
      )
      parts.push(
        `<text x="${padX + 66}" y="${ry}" fill="${escapeXml(fg)}" fill-opacity="0.9" font-family="${sansFont}" font-size="22" font-weight="500">${escapeXml(fitText(row.value, card.showQrOnFront ? 33 : 48))}</text>`,
      )
    })

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<g clip-path="url(#card-bounds)">${parts.join('')}</g></svg>`
  }

  // Standard Vertical Front Layout
  const padX = 52
  const badgeBg = isGradientCard ? '#ffffff' : accent
  const badgeFg = isGradientCard ? accent : accentContrast
  parts.push(renderLogoOrMonogram(card, padX, 60, 76, badgeBg, badgeFg))
  parts.push(
    `<text x="${padX}" y="188" fill="${escapeXml(fg)}" fill-opacity="0.82" font-family="${displayFont}" font-size="26" font-weight="700">${escapeXml(company)}</text>`,
  )
  parts.push(
    `<text x="${padX}" y="310" fill="${escapeXml(fg)}" font-family="${displayFont}" font-size="42" font-weight="700">${escapeXml(name)}</text>`,
  )
  parts.push(
    `<text x="${padX}" y="354" fill="${escapeXml(isGradientCard ? '#ffffff' : accent)}" fill-opacity="${isGradientCard ? '0.88' : '1'}" font-family="${sansFont}" font-size="23" font-weight="600">${escapeXml(role)}</text>`,
  )
  if (tagline) {
    parts.push(
      `<text x="${padX}" y="396" fill="${escapeXml(fg)}" fill-opacity="0.68" font-family="${sansFont}" font-size="18" font-weight="500">${escapeXml(tagline)}</text>`,
    )
  }

  parts.push(`<line x1="${padX}" y1="436" x2="${w - padX}" y2="436" stroke="${escapeXml(fg)}" stroke-opacity="0.14" stroke-width="2"/>`)

  rows.slice(0, 4).forEach((row, idx) => {
    const ry = 496 + idx * 54
    parts.push(
      `<text x="${padX}" y="${ry}" fill="${escapeXml(isGradientCard ? '#ffffff' : accent)}" fill-opacity="${isGradientCard ? '0.78' : '1'}" font-family="${monoFont}" font-size="15" font-weight="700">${escapeXml(row.label)}</text>`,
    )
    parts.push(
      `<text x="${padX + 66}" y="${ry}" fill="${escapeXml(fg)}" fill-opacity="0.92" font-family="${sansFont}" font-size="22" font-weight="500">${escapeXml(fitText(row.value, 30))}</text>`,
    )
  })

  if (card.showQrOnFront) {
    const qrSize = 200
    parts.push(renderQrBox(qrSvgMarkup, Math.round((w - qrSize) / 2), h - qrSize - 56, qrSize, 18, fg))
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${defs}<g clip-path="url(#card-bounds)">${parts.join('')}</g></svg>`
}

export function loadCardDraft(): BusinessCardData | null {
  try {
    const raw = window.localStorage.getItem(CARD_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const merged: BusinessCardData = { ...DEFAULT_BUSINESS_CARD, ...parsed }
    if (!VALID_TEMPLATES.has(merged.template)) merged.template = 'minimal'
    if (merged.orientation !== 'horizontal' && merged.orientation !== 'vertical') {
      merged.orientation = 'horizontal'
    }
    if (merged.qrMode !== 'vcard' && merged.qrMode !== 'linkbio' && merged.qrMode !== 'url' && merged.qrMode !== 'hosted') {
      merged.qrMode = 'vcard'
    }
    return merged
  } catch {
    return null
  }
}

export function saveCardDraft(card: BusinessCardData): void {
  try {
    window.localStorage.setItem(CARD_DRAFT_KEY, JSON.stringify(card))
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
