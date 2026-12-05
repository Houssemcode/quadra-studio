import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckField, ColorField, SelectField, TextField } from './fields'
import {
  CARD_TEMPLATES,
  DEFAULT_BUSINESS_CARD,
  SAMPLE_BUSINESS_CARD,
  buildCardQrPayload,
  buildCardSvgString,
  cardDimensions,
} from '../lib/businessCard'
import type { BusinessCardData, CardQrMode, CardTemplateMeta } from '../lib/businessCard'
import { canWriteWithSession } from '../lib/access'
import type { AccessSession } from '../lib/access'
import { useQrSvgMarkup, svgStringToPngBlob } from '../hooks/useQrSvgMarkup'
import { triggerBlobDownload } from '../hooks/useQrCode'
import { createZipArchive } from '../lib/zip'

interface Props {
  card: BusinessCardData
  linkBioShareUrl: string
  session: AccessSession
  editingSlug: string | null
  hostedUrl: string
  onSessionChange: (next: AccessSession) => void
  onPublishedCard: (slug: string, url: string) => void
  onCancelEdit: () => void
  onRequestUnlock: () => void
  onChange: (next: BusinessCardData) => void
  onOpenInQrStudio: (payloadUrlOrText: string, label: string) => void
  onGoToLinkBio: () => void
}

const MAX_LOGO_BYTES = 2 * 1024 * 1024

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export default function BusinessCardStudio({
  card,
  linkBioShareUrl,
  session,
  editingSlug,
  hostedUrl,
  onSessionChange,
  onPublishedCard,
  onCancelEdit,
  onRequestUnlock,
  onChange,
  onOpenInQrStudio,
  onGoToLinkBio,
}: Props) {
  const isPro = canWriteWithSession(session)
  const [sideView, setSideView] = useState<'front' | 'back' | 'both'>('both')
  const [busy, setBusy] = useState<string | null>(null)
  const [publishing, setPublishing] = useState(false)
  const [slugInput, setSlugInput] = useState(() => editingSlug ?? '')
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const logoInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingSlug) {
      setSlugInput(editingSlug)
    } else if (!slugInput) {
      const suggested = (card.fullName || card.company || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40)
      if (suggested.length >= 3) setSlugInput(suggested)
    }
  }, [editingSlug, card.fullName, card.company])

  const patch = (partial: Partial<BusinessCardData>) => onChange({ ...card, ...partial })

  const applyTemplate = (tpl: CardTemplateMeta) => {
    patch({
      template: tpl.id,
      accentColor: tpl.accentColor,
      accentColor2: tpl.accentColor2,
      bgColor: tpl.bgColor,
      textColor: tpl.textColor,
    })
  }

  const qrPayload = useMemo(
    () => buildCardQrPayload(card, linkBioShareUrl, hostedUrl),
    [card, linkBioShareUrl, hostedUrl],
  )
  const needsQr = card.showQrOnFront || card.showQrOnBack
  const qrColor = card.template === 'midnight' ? '#111426' : card.accentColor
  const qrSvgMarkup = useQrSvgMarkup(qrPayload.value, qrColor, needsQr && !qrPayload.problem && Boolean(qrPayload.value))

  const frontSvg = useMemo(() => buildCardSvgString('front', card, qrSvgMarkup), [card, qrSvgMarkup])
  const backSvg = useMemo(() => buildCardSvgString('back', card, qrSvgMarkup), [card, qrSvgMarkup])

  const dims = cardDimensions(card.orientation)
  const exportScale = isPro ? 2 : 1 // 2x (600 DPI) for Pass Holders, 1x standard for Free Front PNG

  const fileSlug = useMemo(() => {
    const raw = (card.fullName || card.company || 'quadra-card').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    return raw || 'quadra-card'
  }, [card.fullName, card.company])

  function handleLogoUpload(file: File | undefined) {
    if (!file) return
    if (file.size > MAX_LOGO_BYTES) {
      setStatus({ ok: false, text: 'Logo file is larger than 2 MB. Please choose a smaller image.' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      patch({ logo: String(reader.result ?? '') })
      setStatus({ ok: true, text: 'Logo added to business card.' })
    }
    reader.onerror = () => setStatus({ ok: false, text: 'Could not read that image file.' })
    reader.readAsDataURL(file)
  }

  async function downloadSvg(side: 'front' | 'back') {
    const svg = side === 'front' ? frontSvg : backSvg
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    triggerBlobDownload(blob, `${fileSlug}-${side}.svg`)
    setStatus({ ok: true, text: `Saved ${fileSlug}-${side}.svg` })
  }

  async function downloadPng(side: 'front' | 'back') {
    setBusy(`png-${side}`)
    try {
      const svg = side === 'front' ? frontSvg : backSvg
      const blob = await svgStringToPngBlob(svg, dims.width * exportScale, dims.height * exportScale)
      triggerBlobDownload(blob, `${fileSlug}-${side}.png`)
      setStatus({ ok: true, text: `Saved ${fileSlug}-${side}.png (${dims.width * exportScale}×${dims.height * exportScale}px)` })
    } catch {
      setStatus({ ok: false, text: 'Could not export PNG. Try SVG export instead.' })
    } finally {
      setBusy(null)
    }
  }

  async function downloadZipPack() {
    setBusy('zip')
    try {
      const encoder = new TextEncoder()
      const frontPng = await svgStringToPngBlob(frontSvg, dims.width * exportScale, dims.height * exportScale)
      const backPng = await svgStringToPngBlob(backSvg, dims.width * exportScale, dims.height * exportScale)
      const zipBytes = createZipArchive([
        { name: `${fileSlug}-front.png`, data: new Uint8Array(await frontPng.arrayBuffer()) },
        { name: `${fileSlug}-back.png`, data: new Uint8Array(await backPng.arrayBuffer()) },
        { name: `${fileSlug}-front.svg`, data: encoder.encode(frontSvg) },
        { name: `${fileSlug}-back.svg`, data: encoder.encode(backSvg) },
      ])
      const zipBlob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' })
      triggerBlobDownload(zipBlob, `${fileSlug}-business-card-pack.zip`)
      setStatus({ ok: true, text: `Downloaded ${fileSlug}-business-card-pack.zip (4 print files).` })
    } catch {
      setStatus({ ok: false, text: 'Could not create the ZIP pack. Try exporting individual files.' })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-5 px-3 py-5 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_27rem] lg:gap-8">
      {/* Left Column: Editor Controls */}
      <div className="no-print min-w-0 space-y-5 sm:space-y-6">
        {/* Step 1: Identity & Contact */}
        <section
          aria-labelledby="card-identity-heading"
          className="rounded-2xl bg-surface p-4 shadow-[0_1px_3px_rgba(17,20,38,0.06)] ring-1 ring-line sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-lg bg-brand-soft font-display text-sm font-bold text-brand"
              >
                1
              </span>
              <div>
                <h2 id="card-identity-heading" className="font-display text-lg font-bold sm:text-xl">
                  Card details
                </h2>
                <p className="text-xs text-muted">Everything stays in your browser and updates the QR code live.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChange(SAMPLE_BUSINESS_CARD)}
                className="rounded-lg border border-line bg-subtle/70 px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-brand hover:text-brand"
              >
                Load sample
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(DEFAULT_BUSINESS_CARD)
                  if (logoInputRef.current) logoInputRef.current.value = ''
                }}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:border-ink hover:text-ink"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="Full name"
              placeholder="Houssem Eddine Saifi"
              value={card.fullName}
              onChange={(fullName) => patch({ fullName })}
            />
            <TextField
              label="Job title / role"
              placeholder="Product Engineer"
              value={card.jobTitle}
              onChange={(jobTitle) => patch({ jobTitle })}
            />
            <TextField
              label="Company or brand"
              placeholder="Quadra Studio"
              value={card.company}
              onChange={(company) => patch({ company })}
            />
            <TextField
              label="Tagline (optional)"
              placeholder="Privacy-first design tools"
              value={card.tagline}
              onChange={(tagline) => patch({ tagline })}
            />
            <TextField
              label="Email"
              type="email"
              inputMode="email"
              placeholder="hello@quadra.studio"
              value={card.email}
              onChange={(email) => patch({ email })}
            />
            <TextField
              label="Phone"
              type="tel"
              inputMode="tel"
              placeholder="+213 555 01 23 45"
              value={card.phone}
              onChange={(phone) => patch({ phone })}
            />
            <TextField
              label="Website"
              type="url"
              inputMode="url"
              placeholder="quadra.studio"
              value={card.website}
              onChange={(website) => patch({ website })}
            />
            <TextField
              label="Location (optional)"
              placeholder="Algiers · Remote"
              value={card.location}
              onChange={(location) => patch({ location })}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-subtle/40 px-4 py-3">
            <div className="flex items-center gap-3">
              {card.logo ? (
                <img src={card.logo} alt="Uploaded brand logo" className="size-10 rounded-lg bg-white object-contain p-1 ring-1 ring-line" />
              ) : (
                <div className="flex size-10 items-center justify-center rounded-lg bg-brand-soft font-display text-sm font-bold text-brand">
                  Logo
                </div>
              )}
              <div>
                <p className="text-sm font-semibold text-ink">Brand mark or logo</p>
                <p className="text-xs text-muted">PNG, SVG or JPG. Without a logo, your initials monogram is shown.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={logoInputRef}
                id="card-logo-upload"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => handleLogoUpload(e.target.files?.[0])}
                className="sr-only"
              />
              <label
                htmlFor="card-logo-upload"
                className="cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand"
              >
                {card.logo ? 'Change logo' : 'Upload logo'}
              </label>
              {card.logo && (
                <button
                  type="button"
                  onClick={() => {
                    patch({ logo: null })
                    if (logoInputRef.current) logoInputRef.current.value = ''
                  }}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted hover:text-bad"
                >
                  Remove
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Step 2: Templates & Styling */}
        <section
          aria-labelledby="card-design-heading"
          className="rounded-2xl bg-surface p-4 shadow-[0_1px_3px_rgba(17,20,38,0.06)] ring-1 ring-line sm:p-6"
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-lg bg-brand-soft font-display text-sm font-bold text-brand"
            >
              2
            </span>
            <div>
              <h2 id="card-design-heading" className="font-display text-lg font-bold sm:text-xl">
                Template & colors
              </h2>
              <p className="text-xs text-muted">Pick a layout and customize inks for front and back.</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {CARD_TEMPLATES.map((tpl) => {
              const active = card.template === tpl.id
              return (
                <button
                  key={tpl.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => applyTemplate(tpl)}
                  className={`flex flex-col items-start gap-2 rounded-xl border p-3 text-left transition-all ${
                    active
                      ? 'border-brand bg-brand-soft/60 ring-1 ring-brand'
                      : 'border-line bg-subtle/40 hover:border-ink hover:bg-surface'
                  }`}
                >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center gap-1">
                      <span
                        aria-hidden="true"
                        className="size-4 rounded-full ring-1 ring-line"
                        style={{ backgroundColor: tpl.bgColor }}
                      />
                      <span
                        aria-hidden="true"
                        className="size-4 rounded-full ring-1 ring-line"
                        style={{ backgroundColor: tpl.accentColor }}
                      />
                      <span
                        aria-hidden="true"
                        className="size-4 rounded-full ring-1 ring-line"
                        style={{ backgroundColor: tpl.accentColor2 }}
                      />
                    </div>
                    {active && <span className="size-2 rounded-full bg-brand" aria-hidden="true" />}
                  </div>
                  <div>
                    <span className="block text-sm font-semibold text-ink">{tpl.name}</span>
                    <span className="block text-[11px] leading-snug text-muted">{tpl.description}</span>
                  </div>
                </button>
              )
            })}
          </div>

          <div className="mt-5 grid gap-4 border-t border-line/70 pt-5 sm:grid-cols-2">
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink">Card orientation</span>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-subtle p-1 ring-1 ring-line/60">
                {(['horizontal', 'vertical'] as const).map((orient) => {
                  const active = card.orientation === orient
                  return (
                    <button
                      key={orient}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patch({ orientation: orient })}
                      className={`rounded-lg py-2 text-xs font-semibold capitalize transition-all ${
                        active ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {orient === 'horizontal' ? 'Horizontal (3.5×2")' : 'Vertical (2×3.5")'}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="flex items-end pb-1">
              <CheckField
                label="Rounded card corners"
                checked={card.roundedCorners}
                onChange={(roundedCorners) => patch({ roundedCorners })}
                hint="Turn off for sharp square die-cut edges."
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <ColorField label="Accent color" value={card.accentColor} onChange={(accentColor) => patch({ accentColor })} />
            <ColorField
              label="Secondary / gradient"
              value={card.accentColor2}
              onChange={(accentColor2) => patch({ accentColor2 })}
            />
            {card.template !== 'gradient' && (
              <>
                <ColorField label="Card background" value={card.bgColor} onChange={(bgColor) => patch({ bgColor })} />
                <ColorField label="Text color" value={card.textColor} onChange={(textColor) => patch({ textColor })} />
              </>
            )}
          </div>
        </section>

        {/* Step 3: QR Code & Back Side */}
        <section
          aria-labelledby="card-qr-heading"
          className="rounded-2xl bg-surface p-4 shadow-[0_1px_3px_rgba(17,20,38,0.06)] ring-1 ring-line sm:p-6"
        >
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex size-7 items-center justify-center rounded-lg bg-brand-soft font-display text-sm font-bold text-brand"
            >
              3
            </span>
            <div>
              <h2 id="card-qr-heading" className="font-display text-lg font-bold sm:text-xl">
                Smart QR & back side
              </h2>
              <p className="text-xs text-muted">Choose what scanning your business card does.</p>
            </div>
          </div>

          <div className="mt-4 space-y-4">
            <SelectField<CardQrMode>
              label="When someone scans the card QR"
              value={card.qrMode}
              onChange={(qrMode) => patch({ qrMode })}
              options={[
                { value: 'vcard', label: 'Save Contact directly to phone (vCard)' },
                { value: 'hosted', label: 'Open my hosted Digital Card (/c/slug)' },
                { value: 'linkbio', label: 'Open my Quadra Link-in-Bio page' },
                { value: 'url', label: 'Open website / custom URL' },
              ]}
            />

            {card.qrMode === 'url' && (
              <TextField
                label="Custom QR URL (optional, defaults to Website above)"
                type="url"
                inputMode="url"
                placeholder="https://quadra.studio"
                value={card.customQrUrl}
                onChange={(customQrUrl) => patch({ customQrUrl })}
              />
            )}

            {card.qrMode === 'linkbio' && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle/50 px-3.5 py-2.5 text-xs">
                <span className="text-muted">
                  {linkBioShareUrl
                    ? 'Connected to your current Link-in-Bio page.'
                    : 'Your Link-in-Bio page is empty right now.'}
                </span>
                <button
                  type="button"
                  onClick={onGoToLinkBio}
                  className="font-semibold text-brand underline underline-offset-2 hover:text-brand-deep"
                >
                  Edit Link-in-Bio →
                </button>
              </div>
            )}

            {qrPayload.problem && needsQr && (
              <p className="rounded-xl bg-warn-bg px-3 py-2 text-xs font-medium text-warn">{qrPayload.problem}</p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <CheckField
                label="Show QR on front side"
                checked={card.showQrOnFront}
                onChange={(showQrOnFront) => patch({ showQrOnFront })}
              />
              <CheckField
                label="Show QR on back side"
                checked={card.showQrOnBack}
                onChange={(showQrOnBack) => patch({ showQrOnBack })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                label="Back side headline"
                placeholder="Scan to connect"
                value={card.backHeadline}
                onChange={(backHeadline) => patch({ backHeadline })}
              />
              <TextField
                label="Back side subtext"
                placeholder="Save contact details instantly"
                value={card.backSubtext}
                onChange={(backSubtext) => patch({ backSubtext })}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Right Column: Live Print Preview & Exports */}
      <div className="min-w-0 lg:sticky lg:top-6">
        <div className="rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgba(17,20,38,.06),0_14px_34px_-12px_rgba(17,20,38,.18)] ring-1 ring-line">
          <div className="no-print mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-ink">
              Live Card Proof · {dims.width * exportScale}×{dims.height * exportScale}px
            </span>
            <div role="group" aria-label="Card side view" className="flex rounded-lg bg-subtle p-0.5 ring-1 ring-line/60">
              {(['front', 'back', 'both'] as const).map((mode) => {
                const active = sideView === mode
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSideView(mode)}
                    className={`rounded-md px-2 py-1 text-[11px] font-semibold capitalize transition-all ${
                      active ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink'
                    }`}
                  >
                    {mode}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-4">
            {(sideView === 'front' || sideView === 'both') && (
              <div>
                <p className="no-print mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Front</p>
                <div
                  className={`mx-auto overflow-hidden shadow-md ring-1 ring-line/80 ${
                    card.orientation === 'vertical' ? 'max-w-[16rem]' : 'w-full'
                  } ${card.roundedCorners ? 'rounded-xl' : ''}`}
                >
                  <img
                    src={toSvgDataUrl(frontSvg)}
                    alt="Business card front preview"
                    className="block h-auto w-full"
                  />
                </div>
              </div>
            )}

            {(sideView === 'back' || sideView === 'both') && (
              <div>
                <p className="no-print mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted">Back</p>
                <div
                  className={`mx-auto overflow-hidden shadow-md ring-1 ring-line/80 ${
                    card.orientation === 'vertical' ? 'max-w-[16rem]' : 'w-full'
                  } ${card.roundedCorners ? 'rounded-xl' : ''}`}
                >
                  <img
                    src={toSvgDataUrl(backSvg)}
                    alt="Business card back preview"
                    className="block h-auto w-full"
                  />
                </div>
              </div>
            )}
          </div>

          {/* CMYK Print Shop Ink Strip */}
          <div aria-hidden="true" className="mt-4 flex h-1.5 overflow-hidden rounded-full">
            <span className="flex-1 bg-[#00aeef]" />
            <span className="flex-1 bg-[#ec008c]" />
            <span className="flex-1 bg-[#ffe600]" />
            <span className="flex-1 bg-ink" />
          </div>

          <div className="no-print mt-4 space-y-3 border-t border-line/70 pt-4">
            {/* Digital Business Card Hosting (/c/<slug>) */}
            <div className="rounded-xl border border-line bg-subtle/45 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink">
                  {editingSlug ? `Editing /c/${editingSlug}` : 'Host Digital Card (/c/your-name)'}
                </p>
                {editingSlug && (
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    className="text-[11px] font-semibold text-muted underline hover:text-ink"
                  >
                    New draft
                  </button>
                )}
              </div>

              {!editingSlug && (
                <div className="flex items-center gap-1.5">
                  <span className="rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-[11px] text-muted">
                    /c/
                  </span>
                  <input
                    type="text"
                    value={slugInput}
                    placeholder="your-name"
                    aria-label="Business card slug"
                    onChange={(e) => setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                    className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={publishing || (!editingSlug && slugInput.length < 3)}
                  onClick={async () => {
                    if (!isPro) {
                      onRequestUnlock()
                      return
                    }
                    setPublishing(true)
                    setStatus(null)
                    try {
                      const endpoint = editingSlug ? `/api/works/card/${editingSlug}` : '/api/publish/card'
                      const method = editingSlug ? 'PUT' : 'POST'
                      const res = await fetch(endpoint, {
                        method,
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(editingSlug ? { card } : { slug: slugInput, card }),
                      })
                      const data = (await res.json()) as {
                        slug?: string
                        url?: string
                        usedWorks?: number
                        ownedWorks?: AccessSession['ownedWorks']
                        error?: string
                      }
                      if (!res.ok || !data.slug || !data.url) {
                        setStatus({ ok: false, text: data.error ?? 'Could not publish business card.' })
                        return
                      }
                      onPublishedCard(data.slug, data.url)
                      if (typeof data.usedWorks === 'number' && Array.isArray(data.ownedWorks)) {
                        onSessionChange({ ...session, usedWorks: data.usedWorks, ownedWorks: data.ownedWorks })
                      }
                      setStatus({
                        ok: true,
                        text: editingSlug ? `Updated /c/${data.slug}` : `Published live at /c/${data.slug}`,
                      })
                    } catch {
                      setStatus({ ok: false, text: 'Network error while publishing card.' })
                    } finally {
                      setPublishing(false)
                    }
                  }}
                  className="flex-1 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
                >
                  {publishing
                    ? 'Saving…'
                    : !isPro
                      ? '🔒 Publish to /c/slug (Pass Required)'
                      : editingSlug
                        ? 'Save Changes to /c/' + editingSlug
                        : 'Publish Digital Card'}
                </button>
                {hostedUrl && (
                  <a
                    href={hostedUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-line bg-surface px-2.5 py-2 text-xs font-semibold text-ink hover:border-ink"
                  >
                    Open ↗
                  </a>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={busy !== null}
              onClick={() => (isPro ? downloadZipPack() : onRequestUnlock())}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:bg-brand-deep active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
            >
              <span>
                {busy === 'zip'
                  ? 'Packaging print files…'
                  : isPro
                    ? 'Download Both Sides (.zip · PNG + SVG)'
                    : 'Download Both Sides (.zip)'}
              </span>
              {!isPro && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold">
                  🔒 Pro
                </span>
              )}
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => downloadPng('front')}
                className="rounded-xl border border-line bg-subtle/50 px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink hover:bg-surface"
              >
                {busy === 'png-front' ? 'Exporting…' : isPro ? 'Front PNG (Hi-Res)' : 'Front PNG (Free)'}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => (isPro ? downloadPng('back') : onRequestUnlock())}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-subtle/50 px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink hover:bg-surface"
              >
                <span>{busy === 'png-back' ? 'Exporting…' : 'Back PNG'}</span>
                {!isPro && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">🔒</span>}
              </button>
              <button
                type="button"
                onClick={() => (isPro ? downloadSvg('front') : onRequestUnlock())}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-subtle/50 px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink hover:bg-surface"
              >
                <span>Front SVG</span>
                {!isPro && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">🔒</span>}
              </button>
              <button
                type="button"
                onClick={() => (isPro ? downloadSvg('back') : onRequestUnlock())}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-subtle/50 px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink hover:bg-surface"
              >
                <span>Back SVG</span>
                {!isPro && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">🔒</span>}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => (isPro ? window.print() : onRequestUnlock())}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink"
              >
                <span>Print / Save PDF</span>
                {!isPro && <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] text-brand">🔒</span>}
              </button>
              <button
                type="button"
                disabled={!qrPayload.value || Boolean(qrPayload.problem)}
                onClick={() => onOpenInQrStudio(qrPayload.value, card.fullName || card.company || 'Business Card')}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-brand transition-colors hover:border-brand disabled:cursor-not-allowed disabled:text-muted"
              >
                Customize QR in Studio →
              </button>
            </div>

            <p className="min-h-4 text-center text-xs" role="status" aria-live="polite">
              {status ? (
                <span className={status.ok ? 'font-semibold text-ok' : 'font-semibold text-bad'}>{status.text}</span>
              ) : (
                <span className="text-muted">Vector SVG & 600 DPI PNG ready for any print shop.</span>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
