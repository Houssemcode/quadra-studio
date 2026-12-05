/**
 * Pure server/edge renderer for hosted Digital Business Cards at /c/<slug>
 * and their dynamic /c/<slug>/vcard (.vcf) downloads.
 */

import { buildPayload, normalizeUrl } from './payload'
import { buildCardSvgString, splitFullName } from './businessCard'
import type { BusinessCardData } from './businessCard'

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export function buildCardVcardString(card: BusinessCardData, hostedUrl = ''): string {
  const { firstName, lastName } = splitFullName(card.fullName)
  const res = buildPayload('vcard', {
    firstName,
    lastName,
    organization: card.company,
    jobTitle: card.jobTitle,
    mobile: card.phone,
    workPhone: '',
    email: card.email,
    website: card.website.trim() || hostedUrl,
    street: '',
    city: card.location,
    region: '',
    postalCode: '',
    country: '',
    note: card.tagline,
  })
  return res.value
}

export function buildCardStandaloneHtml(card: BusinessCardData, slug: string): string {
  const displayName = card.fullName.trim() || card.company.trim() || 'Digital Business Card'
  const subtitle = [card.jobTitle.trim(), card.company.trim()].filter(Boolean).join(' · ')
  const frontSvg = buildCardSvgString('front', card, null)
  const backSvg = buildCardSvgString('back', card, null)

  const phoneDigits = card.phone.replace(/\D/g, '')
  const actions: { label: string; href: string; primary?: boolean }[] = [
    { label: 'Save Contact (.vcf)', href: `/c/${encodeURIComponent(slug)}/vcard`, primary: true },
  ]
  if (card.phone.trim()) {
    const cleanTel = card.phone.trim().replace(/[^\d+]/g, '')
    if (cleanTel.length >= 3) actions.push({ label: 'Call', href: `tel:${cleanTel}` })
  }
  if (phoneDigits.length >= 6 && phoneDigits.length <= 15) {
    actions.push({ label: 'WhatsApp', href: `https://wa.me/${phoneDigits}` })
  }
  if (card.email.trim()) {
    actions.push({ label: 'Email', href: `mailto:${card.email.trim()}` })
  }
  if (card.website.trim()) {
    actions.push({ label: 'Website', href: normalizeUrl(card.website.trim()) })
  }
  if (card.location.trim()) {
    actions.push({
      label: 'Map',
      href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(card.location.trim())}`,
    })
  }

  const actionsHtml = actions
    .map((a) => {
      const cls = a.primary ? 'btn primary' : 'btn'
      const target = a.href.startsWith('http') ? ' target="_blank" rel="noopener noreferrer"' : ''
      return `<a class="${cls}" href="${escapeHtml(a.href)}"${target}>${escapeHtml(a.label)}</a>`
    })
    .join('\n')

  const accent = /^#[0-9a-fA-F]{6}$/.test(card.accentColor) ? card.accentColor : '#3b33f5'

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(displayName)} · Business Card</title>
  <meta name="description" content="${escapeHtml(subtitle || card.tagline || displayName)}" />
  <style>
    :root { --accent: ${accent}; }
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #eef0f8; color: #111426;
      display: flex; justify-content: center; padding: 32px 16px 48px;
    }
    .wrap { width: 100%; max-width: 520px; text-align: center; }
    h1 { margin: 0; font-size: 24px; font-weight: 800; line-height: 1.2; }
    .sub { margin: 6px 0 0; font-size: 14px; font-weight: 600; color: #52587a; }
    .tagline { margin: 8px auto 0; font-size: 13px; color: #52587a; max-width: 420px; }
    .side-toggle {
      display: inline-flex; gap: 4px; padding: 4px; margin: 20px 0 14px;
      background: #e2e6f3; border-radius: 12px;
    }
    .side-btn {
      border: 0; background: transparent; padding: 7px 16px; border-radius: 9px;
      font-size: 12px; font-weight: 700; color: #52587a; cursor: pointer;
    }
    .side-btn.active { background: #ffffff; color: #111426; box-shadow: 0 1px 3px rgba(17,20,38,0.12); }
    .card-frame {
      margin: 0 auto; overflow: hidden; border-radius: 16px;
      box-shadow: 0 14px 34px -12px rgba(17, 20, 38, 0.25);
      border: 1px solid #d5d9ec; background: #ffffff;
      max-width: ${card.orientation === 'vertical' ? '300px' : '480px'};
    }
    .card-frame img { display: block; width: 100%; height: auto; }
    .hidden { display: none; }
    .actions {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px; margin-top: 22px;
    }
    .btn {
      display: flex; align-items: center; justify-content: center;
      padding: 12px 14px; border-radius: 12px; text-decoration: none;
      font-size: 13px; font-weight: 700;
      background: #ffffff; color: #111426; border: 1px solid #d5d9ec;
    }
    .btn.primary {
      grid-column: span 2;
      background: var(--accent); color: #ffffff; border-color: var(--accent);
    }
    footer { margin-top: 30px; font-size: 12px; color: #52587a; }
    footer a { color: inherit; text-decoration: none; font-weight: 600; }
  </style>
</head>
<body>
  <main class="wrap">
    <h1>${escapeHtml(displayName)}</h1>
    ${subtitle ? `<p class="sub">${escapeHtml(subtitle)}</p>` : ''}
    ${card.tagline.trim() ? `<p class="tagline">${escapeHtml(card.tagline.trim())}</p>` : ''}

    <div class="side-toggle" role="group" aria-label="Card side">
      <button type="button" class="side-btn active" id="btn-front" onclick="showSide('front')">Front</button>
      <button type="button" class="side-btn" id="btn-back" onclick="showSide('back')">Back</button>
    </div>

    <div class="card-frame">
      <img id="img-front" src="${escapeHtml(toSvgDataUrl(frontSvg))}" alt="${escapeHtml(displayName)} card front" />
      <img id="img-back" class="hidden" src="${escapeHtml(toSvgDataUrl(backSvg))}" alt="${escapeHtml(displayName)} card back" />
    </div>

    <div class="actions">
      ${actionsHtml}
    </div>

    <footer><a href="/">Powered by Quadra</a></footer>
  </main>
  <script>
    function showSide(side) {
      var isFront = side === 'front';
      document.getElementById('img-front').classList.toggle('hidden', !isFront);
      document.getElementById('img-back').classList.toggle('hidden', isFront);
      document.getElementById('btn-front').classList.toggle('active', isFront);
      document.getElementById('btn-back').classList.toggle('active', !isFront);
    }
  </script>
</body>
</html>`
}
