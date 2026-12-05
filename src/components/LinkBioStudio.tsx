import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckField, ColorField, SelectField, TextField } from './fields'
import LinkBioPageView from './LinkBioPageView'
import {
  BIO_THEMES,
  DEFAULT_LINK_BIO,
  SAMPLE_LINK_BIO,
  buildBioStandaloneHtml,
  getThemeMeta,
  hasBioContent,
  sanitizeSafeUrl,
  suggestBioSlug,
} from '../lib/linkBio'
import type {
  BioAvatarMode,
  BioButtonStyle,
  BioLinkIcon,
  BioLinkItem,
  BioSocialKey,
  LinkBioData,
  PublishedBioRecord,
} from '../lib/linkBio'
import { fitsInQr, byteLength, capacityFor } from '../lib/payload'
import { FREE_MAX_BIO_LINKS, canWriteWithSession, hasProFeatures } from '../lib/access'
import type { AccessSession } from '../lib/access'
import { useQrSvgMarkup, svgStringToPngBlob } from '../hooks/useQrSvgMarkup'
import { triggerBlobDownload } from '../hooks/useQrCode'

interface Props {
  bio: LinkBioData
  shareUrl: string
  published: PublishedBioRecord | null
  editingSlug: string | null
  session: AccessSession
  onSessionChange: (next: AccessSession) => void
  onCancelEdit: () => void
  onRequestUnlock: () => void
  onPublishedChange: (next: PublishedBioRecord | null) => void
  onChange: (next: LinkBioData) => void
  onPreviewFullScreen: () => void
  onOpenInQrStudio: (url: string, label: string) => void
  onCreateBusinessCardFromBio: () => void
}

const MAX_AVATAR_BYTES = 2 * 1024 * 1024

const ICON_OPTIONS: { value: BioLinkIcon; label: string }[] = [
  { value: 'link', label: 'Link' },
  { value: 'globe', label: 'Website' },
  { value: 'shop', label: 'Shop / Store' },
  { value: 'video', label: 'Video' },
  { value: 'calendar', label: 'Booking / Calendar' },
  { value: 'mail', label: 'Newsletter / Email' },
  { value: 'code', label: 'Code / GitHub' },
  { value: 'music', label: 'Music / Podcast' },
  { value: 'file', label: 'Document / PDF' },
]

const SOCIAL_FIELDS: { key: BioSocialKey; label: string; placeholder: string }[] = [
  { key: 'instagram', label: 'Instagram', placeholder: '@username' },
  { key: 'x', label: 'X (Twitter)', placeholder: '@username' },
  { key: 'linkedin', label: 'LinkedIn', placeholder: 'username or profile URL' },
  { key: 'github', label: 'GitHub', placeholder: 'username' },
  { key: 'youtube', label: 'YouTube', placeholder: '@channel' },
  { key: 'tiktok', label: 'TikTok', placeholder: '@username' },
  { key: 'whatsapp', label: 'WhatsApp', placeholder: '+213 555 01 23 45' },
  { key: 'telegram', label: 'Telegram', placeholder: '@username' },
  { key: 'email', label: 'Email', placeholder: 'hello@example.com' },
]

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export default function LinkBioStudio({
  bio,
  shareUrl,
  published,
  editingSlug,
  session,
  onSessionChange,
  onCancelEdit,
  onRequestUnlock,
  onPublishedChange,
  onChange,
  onPreviewFullScreen,
  onOpenInQrStudio,
  onCreateBusinessCardFromBio,
}: Props) {
  const isPro = hasProFeatures(session)
  const canWrite = canWriteWithSession(session)
  const ownedBioSlugs = session.ownedWorks.filter((w) => w.type === 'bio').map((w) => w.slug)
  const enabledLinksCount = bio.links.filter((l) => l.enabled).length
  const freeLinkCapReached = !isPro && enabledLinksCount >= FREE_MAX_BIO_LINKS
  const [rightTab, setRightTab] = useState<'phone' | 'share'>('phone')
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const [kvConfigured, setKvConfigured] = useState<boolean | null>(null)
  const [slugInput, setSlugInput] = useState<string>(() => editingSlug ?? published?.slug ?? suggestBioSlug(bio))
  const [publishing, setPublishing] = useState(false)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    fetch('/api/bio/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { kvConfigured?: boolean } | null) => {
        if (active) setKvConfigured(Boolean(data?.kvConfigured))
      })
      .catch(() => {
        if (active) setKvConfigured(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (editingSlug) {
      setSlugInput(editingSlug)
    } else if (published?.slug) {
      setSlugInput(published.slug)
    } else if (!slugInput) {
      const suggested = suggestBioSlug(bio)
      if (suggested) setSlugInput(suggested)
    }
  }, [editingSlug, published?.slug, bio.handle, bio.displayName])

  const patch = (partial: Partial<LinkBioData>) => onChange({ ...bio, ...partial })

  const activeTheme = getThemeMeta(bio.theme)
  const hasContent = hasBioContent(bio)
  const targetQrUrl = useMemo(() => {
    const custom = sanitizeSafeUrl(bio.customHostedUrl)
    return custom || published?.url || (hasContent ? shareUrl : '')
  }, [bio.customHostedUrl, published?.url, hasContent, shareUrl])

  const qrFits = targetQrUrl ? fitsInQr(targetQrUrl, 'M') : false
  const qrBytes = targetQrUrl ? byteLength(targetQrUrl) : 0
  const qrMax = capacityFor('M')

  const qrSvg = useQrSvgMarkup(targetQrUrl, bio.accentColor || activeTheme.defaultAccent, Boolean(targetQrUrl && qrFits))

  function updateLink(id: string, partial: Partial<BioLinkItem>) {
    if (partial.enabled === true && !isPro) {
      const current = bio.links.find((l) => l.id === id)
      if (current && !current.enabled && enabledLinksCount >= FREE_MAX_BIO_LINKS) {
        onRequestUnlock()
        return
      }
    }
    patch({
      links: bio.links.map((l) => (l.id === id ? { ...l, ...partial } : l)),
    })
  }

  function addLink() {
    if (!isPro && enabledLinksCount >= FREE_MAX_BIO_LINKS) {
      onRequestUnlock()
      return
    }
    const nextId = `link-${Date.now().toString(36)}`
    patch({
      links: [
        ...bio.links,
        {
          id: nextId,
          title: '',
          url: '',
          subtitle: '',
          icon: 'link',
          featured: false,
          enabled: true,
        },
      ],
    })
  }

  function removeLink(id: string) {
    patch({ links: bio.links.filter((l) => l.id !== id) })
  }

  function moveLink(index: number, delta: -1 | 1) {
    const target = index + delta
    if (target < 0 || target >= bio.links.length) return
    const next = [...bio.links]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    patch({ links: next })
  }

  function handleAvatarUpload(file: File | undefined) {
    if (!file) return
    if (file.size > MAX_AVATAR_BYTES) {
      setStatus({ ok: false, text: 'Avatar photo is larger than 2 MB. Try a smaller image.' })
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      patch({ avatarMode: 'upload', avatarUpload: String(reader.result ?? '') })
      setStatus({ ok: true, text: 'Avatar uploaded (included in preview & HTML export).' })
    }
    reader.onerror = () => setStatus({ ok: false, text: 'Could not read that image.' })
    reader.readAsDataURL(file)
  }

  async function copyShareLink() {
    if (!targetQrUrl || !navigator.clipboard) return
    try {
      await navigator.clipboard.writeText(targetQrUrl)
      setStatus({ ok: true, text: 'Copied live Link-in-Bio URL to clipboard.' })
    } catch {
      setStatus({ ok: false, text: 'Could not copy automatically. Select and copy the link below.' })
    }
  }

  function downloadStandaloneHtml() {
    const html = buildBioStandaloneHtml(bio)
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
    const slug = (bio.handle || bio.displayName || 'link-in-bio')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '')
    triggerBlobDownload(blob, `${slug || 'link-in-bio'}-index.html`)
    setStatus({ ok: true, text: `Downloaded ${slug || 'link-in-bio'}-index.html` })
  }

  async function downloadBioQr(format: 'png' | 'svg') {
    if (!qrSvg) return
    const slug = (bio.handle || bio.displayName || 'bio')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
    if (format === 'svg') {
      triggerBlobDownload(new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' }), `${slug || 'bio'}-qr.svg`)
      setStatus({ ok: true, text: `Saved ${slug || 'bio'}-qr.svg` })
      return
    }
    try {
      const png = await svgStringToPngBlob(qrSvg, 1024, 1024)
      triggerBlobDownload(png, `${slug || 'bio'}-qr.png`)
      setStatus({ ok: true, text: `Saved ${slug || 'bio'}-qr.png` })
    } catch {
      setStatus({ ok: false, text: 'Could not export QR PNG.' })
    }
  }

  return (
    <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-5 px-3 py-5 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_24.5rem] lg:gap-8">
      {/* Left Column: Builder Forms */}
      <div className="no-print min-w-0 space-y-5 sm:space-y-6">
        {/* Step 1: Profile */}
        <section
          aria-labelledby="bio-profile-heading"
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
                <h2 id="bio-profile-heading" className="font-display text-lg font-bold sm:text-xl">
                  Profile & bio
                </h2>
                <p className="text-xs text-muted">Build a mobile landing page with instant share link & HTML export.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChange(SAMPLE_LINK_BIO)}
                className="rounded-lg border border-line bg-subtle/70 px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-brand hover:text-brand"
              >
                Load sample
              </button>
              <button
                type="button"
                onClick={() => {
                  onChange(DEFAULT_LINK_BIO)
                  if (avatarInputRef.current) avatarInputRef.current.value = ''
                }}
                className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:border-ink hover:text-ink"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <TextField
              label="Display name"
              placeholder="Houssem Eddine Saifi"
              value={bio.displayName}
              onChange={(displayName) => patch({ displayName })}
            />
            <TextField
              label="Handle (optional)"
              placeholder="@houssemcode"
              value={bio.handle}
              onChange={(handle) => patch({ handle })}
            />
          </div>

          <div className="mt-4 space-y-4">
            <TextField
              label="Headline / role"
              placeholder="Software Engineer · Open Source Builder"
              value={bio.headline}
              onChange={(headline) => patch({ headline })}
            />
            <TextField
              label="Short bio"
              multiline
              rows={2}
              placeholder="Share what you build, offer, or write about…"
              value={bio.bio}
              onChange={(text) => patch({ bio: text })}
            />
          </div>

          {/* Avatar Mode */}
          <div className="mt-5 rounded-xl border border-line bg-subtle/40 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">Profile avatar</span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-subtle p-1 ring-1 ring-line/60">
                {(
                  [
                    { id: 'initials', label: 'Initials' },
                    { id: 'emoji', label: 'Emoji' },
                    { id: 'url', label: 'Image URL' },
                    { id: 'upload', label: 'Upload' },
                  ] as { id: BioAvatarMode; label: string }[]
                ).map((m) => {
                  const active = bio.avatarMode === m.id
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patch({ avatarMode: m.id })}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-all ${
                        active ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {m.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {bio.avatarMode === 'emoji' && (
              <TextField
                label="Avatar emoji"
                placeholder="✨"
                value={bio.avatarEmoji}
                onChange={(avatarEmoji) => patch({ avatarEmoji })}
              />
            )}

            {bio.avatarMode === 'url' && (
              <TextField
                label="Avatar image URL"
                type="url"
                inputMode="url"
                placeholder="https://github.com/Houssemcode.png"
                value={bio.avatarUrl}
                onChange={(avatarUrl) => patch({ avatarUrl })}
                hint="External URLs stay tiny inside your shareable link & QR code."
              />
            )}

            {bio.avatarMode === 'upload' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted">
                  Uploaded photos are embedded into the standalone HTML export. Compact `#bio=` URLs fall back to initials.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    ref={avatarInputRef}
                    id="bio-avatar-upload"
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                    className="sr-only"
                  />
                  <label
                    htmlFor="bio-avatar-upload"
                    className="cursor-pointer rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand"
                  >
                    {bio.avatarUpload ? 'Change photo' : 'Choose photo'}
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Save Contact vCard Toggle */}
          <div className="mt-4 rounded-xl border border-line bg-subtle/30 p-3.5 space-y-3">
            <CheckField
              label="Include a “Save Contact (.vcf)” button on the page"
              checked={bio.showSaveContact}
              onChange={(showSaveContact) => patch({ showSaveContact })}
              hint="Lets visitors save your phone, email and company straight to their address book."
            />
            {bio.showSaveContact && (
              <div className="grid gap-3 pt-1 sm:grid-cols-3">
                <TextField
                  label="Contact email"
                  type="email"
                  placeholder="hello@example.com"
                  value={bio.contactEmail}
                  onChange={(contactEmail) => patch({ contactEmail })}
                />
                <TextField
                  label="Phone"
                  type="tel"
                  placeholder="+213 555 01 23 45"
                  value={bio.contactPhone}
                  onChange={(contactPhone) => patch({ contactPhone })}
                />
                <TextField
                  label="Company"
                  placeholder="Quadra Studio"
                  value={bio.contactOrg}
                  onChange={(contactOrg) => patch({ contactOrg })}
                />
              </div>
            )}
          </div>
        </section>

        {/* Step 2: Links & Socials */}
        <section
          aria-labelledby="bio-links-heading"
          className="rounded-2xl bg-surface p-4 shadow-[0_1px_3px_rgba(17,20,38,0.06)] ring-1 ring-line sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="flex size-7 items-center justify-center rounded-lg bg-brand-soft font-display text-sm font-bold text-brand"
              >
                2
              </span>
              <div>
                <h2 id="bio-links-heading" className="font-display text-lg font-bold sm:text-xl">
                  Links & social buttons
                </h2>
                <p className="text-xs text-muted">Reorder, highlight featured links, or toggle visibility anytime.</p>
              </div>
            </div>
            <button
              type="button"
              onClick={addLink}
              className="rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-brand-deep"
            >
              {freeLinkCapReached
                ? `Free limit (${FREE_MAX_BIO_LINKS}/${FREE_MAX_BIO_LINKS}) · Unlock Pro`
                : '+ Add link'}
            </button>
          </div>
          {!isPro && (
            <p className="mt-2 text-xs text-muted">
              Free plan includes up to {FREE_MAX_BIO_LINKS} active links ({enabledLinksCount}/{FREE_MAX_BIO_LINKS} used).{' '}
              <button
                type="button"
                onClick={onRequestUnlock}
                className="font-semibold text-brand underline underline-offset-2 hover:text-brand-deep"
              >
                Unlock Pro for unlimited links
              </button>
            </p>
          )}

          <div className="mt-4 space-y-3">
            {bio.links.map((item, idx) => (
              <div
                key={item.id}
                className={`rounded-xl border p-3.5 transition-colors ${
                  item.enabled ? 'border-line bg-subtle/35' : 'border-line/60 bg-subtle/15 opacity-70'
                }`}
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-surface px-2 py-0.5 font-mono text-[11px] font-bold text-muted ring-1 ring-line">
                      #{idx + 1}
                    </span>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink">
                      <input
                        type="checkbox"
                        checked={item.enabled}
                        onChange={(e) => updateLink(item.id, { enabled: e.target.checked })}
                        className="size-4 accent-brand"
                      />
                      Visible
                    </label>
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-ink">
                      <input
                        type="checkbox"
                        checked={item.featured}
                        onChange={(e) => updateLink(item.id, { featured: e.target.checked })}
                        className="size-4 accent-brand"
                      />
                      Highlight
                    </label>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveLink(idx, -1)}
                      aria-label="Move link up"
                      className="rounded-md border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink hover:border-ink disabled:opacity-40"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === bio.links.length - 1}
                      onClick={() => moveLink(idx, 1)}
                      aria-label="Move link down"
                      className="rounded-md border border-line bg-surface px-2 py-1 text-xs font-semibold text-ink hover:border-ink disabled:opacity-40"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      onClick={() => removeLink(item.id)}
                      aria-label="Delete link"
                      className="rounded-md border border-line bg-surface px-2 py-1 text-xs font-semibold text-muted hover:border-bad hover:text-bad"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField
                    label="Button title"
                    placeholder="My Portfolio"
                    value={item.title}
                    onChange={(title) => updateLink(item.id, { title })}
                  />
                  <TextField
                    label="Destination URL"
                    type="url"
                    inputMode="url"
                    placeholder="https://example.com"
                    value={item.url}
                    onChange={(url) => updateLink(item.id, { url })}
                  />
                  <TextField
                    label="Subtitle (optional)"
                    placeholder="Case studies & projects"
                    value={item.subtitle}
                    onChange={(subtitle) => updateLink(item.id, { subtitle })}
                  />
                  <SelectField<BioLinkIcon>
                    label="Icon"
                    value={item.icon}
                    onChange={(icon) => updateLink(item.id, { icon })}
                    options={ICON_OPTIONS}
                  />
                </div>
              </div>
            ))}
          </div>

          <details className="mt-5 rounded-xl border border-line bg-subtle/30 px-4 py-3">
            <summary className="cursor-pointer text-sm font-semibold text-ink">
              Social profile pills (optional)
            </summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {SOCIAL_FIELDS.map((sf) => (
                <TextField
                  key={sf.key}
                  label={sf.label}
                  placeholder={sf.placeholder}
                  value={bio.socials[sf.key] ?? ''}
                  onChange={(val) =>
                    patch({
                      socials: { ...bio.socials, [sf.key]: val },
                    })
                  }
                />
              ))}
            </div>
          </details>
        </section>

        {/* Step 3: Theme & Buttons */}
        <section
          aria-labelledby="bio-theme-heading"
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
              <h2 id="bio-theme-heading" className="font-display text-lg font-bold sm:text-xl">
                Theme & hosting
              </h2>
              <p className="text-xs text-muted">Style your page and connect it to a QR code or custom domain.</p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {BIO_THEMES.map((t) => {
              const active = bio.theme === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => patch({ theme: t.id, accentColor: t.defaultAccent })}
                  className={`flex items-center gap-2.5 rounded-xl border p-2.5 text-left transition-all ${
                    active
                      ? 'border-brand bg-brand-soft/60 ring-1 ring-brand'
                      : 'border-line bg-subtle/40 hover:border-ink hover:bg-surface'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="size-8 shrink-0 rounded-lg ring-1 ring-line"
                    style={{ background: t.bgCss }}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-ink sm:text-sm">{t.name}</span>
                    <span className="block text-[10px] text-muted">{t.isDark ? 'Dark' : 'Light'}</span>
                  </span>
                </button>
              )
            })}
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <ColorField
              label="Accent color"
              value={bio.accentColor}
              onChange={(accentColor) => patch({ accentColor })}
            />
            <div>
              <span className="mb-1.5 block text-sm font-medium text-ink">Button corners</span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-subtle p-1 ring-1 ring-line/60">
                {(['pill', 'rounded', 'sharp'] as BioButtonStyle[]).map((bs) => {
                  const active = bio.buttonStyle === bs
                  return (
                    <button
                      key={bs}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patch({ buttonStyle: bs })}
                      className={`rounded-lg py-2 text-xs font-semibold capitalize transition-all ${
                        active ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                      }`}
                    >
                      {bs}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-4 border-t border-line/70 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-subtle/40 px-3.5 py-2.5">
              <div>
                <p className="text-xs font-semibold text-ink">Remove “Powered by Quadra” badge</p>
                <p className="text-[11px] text-muted">Included with Pro & Agency Passes.</p>
              </div>
              {isPro ? (
                <CheckField
                  label="Hide badge"
                  checked={Boolean(bio.hideBranding)}
                  onChange={(hideBranding) => patch({ hideBranding })}
                />
              ) : (
                <button
                  type="button"
                  onClick={onRequestUnlock}
                  className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-deep"
                >
                  Unlock Pro
                </button>
              )}
            </div>

            <TextField
              label="Custom hosted URL (optional)"
              type="url"
              inputMode="url"
              placeholder="https://links.yourdomain.com"
              value={bio.customHostedUrl}
              onChange={(customHostedUrl) => patch({ customHostedUrl })}
              hint="If you download index.html and host it on your own domain, enter its URL here so the QR code points there instead of the #bio= link."
            />
          </div>
        </section>
      </div>

      {/* Right Column: Live Mobile Preview & Share/Export */}
      <div className="min-w-0 lg:sticky lg:top-6">
        <div className="rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgba(17,20,38,.06),0_14px_34px_-12px_rgba(17,20,38,.18)] ring-1 ring-line">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div role="group" aria-label="Link-in-Bio preview mode" className="grid w-full grid-cols-2 gap-1 rounded-xl bg-subtle p-1 ring-1 ring-line/60">
              <button
                type="button"
                aria-pressed={rightTab === 'phone'}
                onClick={() => setRightTab('phone')}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  rightTab === 'phone' ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                }`}
              >
                Mobile preview
              </button>
              <button
                type="button"
                aria-pressed={rightTab === 'share'}
                onClick={() => setRightTab('share')}
                className={`rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  rightTab === 'share' ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                }`}
              >
                Share, HTML & QR
              </button>
            </div>
          </div>

          {rightTab === 'phone' ? (
            <div>
              {/* Realistic phone bezel */}
              <div className="mx-auto max-w-[20.5rem] overflow-hidden rounded-[2rem] border-[6px] border-ink bg-ink shadow-xl">
                <div className="flex justify-center bg-ink py-1.5">
                  <span className="h-1.5 w-14 rounded-full bg-white/20" aria-hidden="true" />
                </div>
                <div className="max-h-[34rem] overflow-y-auto rounded-b-[1.5rem]">
                  <LinkBioPageView bio={bio} mode="embedded" />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Hosted /u/<slug> publishing on Cloudflare Workers KV */}
              <div className="rounded-xl border border-line bg-subtle/50 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    {editingSlug ? `Editing /u/${editingSlug}` : 'Host on Quadra (/u/your-name)'}
                  </p>
                  {editingSlug ? (
                    <button
                      type="button"
                      onClick={onCancelEdit}
                      className="text-[11px] font-semibold text-muted underline hover:text-ink"
                    >
                      New draft
                    </button>
                  ) : published ? (
                    <span className="rounded-full bg-ok-bg px-2 py-0.5 text-[10px] font-semibold text-ok">
                      Live
                    </span>
                  ) : null}
                </div>

                {kvConfigured ? (
                  <>
                    {ownedBioSlugs.length > 0 && (
                      <div className="rounded-lg border border-line bg-surface p-2">
                        <p className="mb-1.5 text-[11px] font-semibold text-muted">
                          Your hosted bios ({session.usedWorks} / {session.quota} total works)
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {ownedBioSlugs.map((s) => (
                            <button
                              key={s}
                              type="button"
                              disabled={!canWrite}
                              onClick={async () => {
                                const res = await fetch(`/api/works/bio/${s}`)
                                if (res.ok) {
                                  const loaded = (await res.json()) as {
                                    slug: string
                                    url: string
                                    bio: LinkBioData
                                  }
                                  onChange(loaded.bio)
                                  setSlugInput(loaded.slug)
                                  onPublishedChange({
                                    slug: loaded.slug,
                                    url: loaded.url,
                                    editToken: '',
                                  })
                                  setStatus({ ok: true, text: `Loaded /u/${loaded.slug} into editor.` })
                                }
                              }}
                              className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors disabled:opacity-50 ${
                                slugInput === s
                                  ? 'bg-brand text-white'
                                  : 'bg-subtle text-ink hover:bg-brand-soft hover:text-brand'
                              }`}
                            >
                              /u/{s}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {!editingSlug && (
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-[11px] text-muted">
                          /u/
                        </span>
                        <input
                          type="text"
                          value={slugInput}
                          placeholder="your-handle"
                          aria-label="Custom page handle"
                          onChange={(e) =>
                            setSlugInput(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                          }
                          className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!hasContent || publishing || (!editingSlug && slugInput.length < 3)}
                        onClick={async () => {
                          if (!canWrite) {
                            onRequestUnlock()
                            return
                          }
                          setPublishing(true)
                          setStatus(null)
                          try {
                            const endpoint = editingSlug ? `/api/works/bio/${editingSlug}` : '/api/publish/bio'
                            const method = editingSlug ? 'PUT' : 'POST'
                            const res = await fetch(endpoint, {
                              method,
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify(editingSlug ? { bio } : { slug: slugInput, bio }),
                            })
                            const data = (await res.json()) as {
                              slug?: string
                              url?: string
                              usedWorks?: number
                              ownedWorks?: AccessSession['ownedWorks']
                              error?: string
                            }
                            if (!res.ok || !data.slug || !data.url) {
                              setStatus({ ok: false, text: data.error ?? 'Could not publish page.' })
                              return
                            }
                            onPublishedChange({ slug: data.slug, url: data.url, editToken: '' })
                            if (typeof data.usedWorks === 'number' && Array.isArray(data.ownedWorks)) {
                              onSessionChange({
                                ...session,
                                usedWorks: data.usedWorks,
                                ownedWorks: data.ownedWorks,
                              })
                            }
                            setStatus({
                              ok: true,
                              text: editingSlug ? `Updated /u/${data.slug}` : `Published live at /u/${data.slug}`,
                            })
                          } catch {
                            setStatus({ ok: false, text: 'Network error while publishing.' })
                          } finally {
                            setPublishing(false)
                          }
                        }}
                        className="flex-1 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
                      >
                        {publishing
                          ? 'Saving…'
                          : !canWrite
                            ? 'Publish to /u/slug (Pass Required)'
                            : editingSlug
                              ? `Save Changes to /u/${editingSlug}`
                              : 'Publish page'}
                      </button>
                      {published && (
                        <>
                          <a
                            href={published.url}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                          >
                            Open ↗
                          </a>
                          <button
                            type="button"
                            disabled={publishing || !canWrite}
                            onClick={async () => {
                              setPublishing(true)
                              try {
                                const res = await fetch(`/api/works/bio/${published.slug}`, {
                                  method: 'DELETE',
                                })
                                if (res.ok) {
                                  const delData = (await res.json().catch(() => ({}))) as {
                                    usedWorks?: number
                                    ownedWorks?: AccessSession['ownedWorks']
                                  }
                                  onPublishedChange(null)
                                  if (typeof delData.usedWorks === 'number' && Array.isArray(delData.ownedWorks)) {
                                    onSessionChange({
                                      ...session,
                                      usedWorks: delData.usedWorks,
                                      ownedWorks: delData.ownedWorks,
                                    })
                                  }
                                  setStatus({ ok: true, text: 'Unpublished hosted page.' })
                                } else {
                                  setStatus({ ok: false, text: 'Could not unpublish page.' })
                                }
                              } catch {
                                setStatus({ ok: false, text: 'Network error while unpublishing.' })
                              } finally {
                                setPublishing(false)
                              }
                            }}
                            className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted hover:border-bad hover:text-bad"
                          >
                            Unpublish
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] leading-relaxed text-muted">
                    {kvConfigured === false
                      ? 'Add a BIO_KV namespace in wrangler.jsonc to publish short /u/name pages on Cloudflare Workers. Instant #bio= links & HTML export work right now.'
                      : 'Checking Worker hosting…'}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-line bg-subtle/50 p-3">
                <p className="text-xs font-semibold text-ink">
                  {bio.customHostedUrl.trim()
                    ? 'Custom Hosted URL'
                    : published?.url
                      ? 'Hosted Worker URL'
                      : 'Instant Serverless Share Link (#bio=)'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">
                  {published?.url && !bio.customHostedUrl.trim()
                    ? 'Your page is hosted at a clean short URL on Cloudflare Workers.'
                    : 'Your page data is encoded directly inside the URL hash—no database or account required.'}
                </p>
                {targetQrUrl ? (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={targetQrUrl}
                      aria-label="Shareable Link-in-Bio URL"
                      onFocus={(e) => e.target.select()}
                      className="min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 font-mono text-[11px] text-ink"
                    />
                    <button
                      type="button"
                      onClick={copyShareLink}
                      className="shrink-0 rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-deep"
                    >
                      Copy
                    </button>
                  </div>
                ) : (
                  <p className="mt-2 text-xs font-medium text-warn">Add a name or at least one link to generate your share URL.</p>
                )}
              </div>

              {targetQrUrl && (
                <div className="rounded-xl border border-line bg-subtle/40 p-3.5 text-center">
                  {qrFits && qrSvg ? (
                    <>
                      <div className="mx-auto w-44 overflow-hidden rounded-xl bg-white p-2 shadow-xs ring-1 ring-line">
                        <img src={toSvgDataUrl(qrSvg)} alt="QR code for your Link-in-Bio page" className="block h-auto w-full" />
                      </div>
                      <p className="mt-2 text-[11px] text-muted">
                        Fits in QR ({qrBytes} / {qrMax} bytes)
                      </p>
                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => downloadBioQr('png')}
                          className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                        >
                          Download QR PNG
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadBioQr('svg')}
                          className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                        >
                          Download QR SVG
                        </button>
                      </div>
                    </>
                  ) : (
                    <p className="text-xs font-medium text-warn">
                      Your page has {qrBytes} bytes, which exceeds QR capacity ({qrMax} bytes). Trim bio text/links or enter a short Custom Hosted URL.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Persistent Quick Actions */}
          <div className="mt-4 space-y-2 border-t border-line/70 pt-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!hasContent}
                onClick={onPreviewFullScreen}
                className="rounded-xl bg-brand px-3 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
              >
                Open Live Preview
              </button>
              <button
                type="button"
                disabled={!hasContent}
                onClick={downloadStandaloneHtml}
                className="rounded-xl border-2 border-ink bg-surface px-3 py-2.5 text-xs font-semibold text-ink transition-colors hover:bg-ink hover:text-surface disabled:cursor-not-allowed disabled:border-line disabled:text-muted"
              >
                Export index.html
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!targetQrUrl || !qrFits}
                onClick={() => onOpenInQrStudio(targetQrUrl, bio.displayName || bio.handle || 'Link in Bio')}
                className="rounded-xl border border-line bg-subtle/50 px-2.5 py-2 text-xs font-semibold text-brand transition-colors hover:border-brand disabled:cursor-not-allowed disabled:text-muted"
              >
                Style QR in Studio →
              </button>
              <button
                type="button"
                onClick={onCreateBusinessCardFromBio}
                className="rounded-xl border border-line bg-subtle/50 px-2.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-ink"
              >
                Make Business Card →
              </button>
            </div>

            <p className="min-h-4 text-center text-xs" role="status" aria-live="polite">
              {status ? (
                <span className={status.ok ? 'font-semibold text-ok' : 'font-semibold text-bad'}>{status.text}</span>
              ) : (
                <span className="text-muted">Export a single HTML file or share directly via URL & QR.</span>
              )}
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
