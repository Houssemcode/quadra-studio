import type { ReactNode } from 'react'
import {
  buildBioVcardString,
  getBioInitials,
  getThemeMeta,
  resolveSocialUrl,
  sanitizeSafeUrl,
} from '../lib/linkBio'
import type { BioLinkIcon, BioSocialKey, LinkBioData } from '../lib/linkBio'
import { triggerBlobDownload } from '../hooks/useQrCode'

interface Props {
  bio: LinkBioData
  /** 'embedded' renders inside the studio phone preview; 'standalone' renders full-page. */
  mode?: 'embedded' | 'standalone'
  onBackToEditor?: () => void
  onCloneToEditor?: () => void
}

function LinkIconGlyph({ icon }: { icon: BioLinkIcon }) {
  const paths: Record<BioLinkIcon, ReactNode> = {
    link: (
      <>
        <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
        <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
      </>
    ),
    globe: (
      <>
        <circle cx="12" cy="12" r="10" />
        <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
      </>
    ),
    shop: (
      <>
        <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
        <path d="M3 6h18M16 10a4 4 0 0 1-8 0" />
      </>
    ),
    video: (
      <>
        <rect x="2" y="6" width="14" height="12" rx="2" />
        <path d="m22 8-6 4 6 4V8Z" />
      </>
    ),
    calendar: (
      <>
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </>
    ),
    mail: (
      <>
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m22 7-10 7L2 7" />
      </>
    ),
    code: (
      <>
        <polyline points="16 18 22 12 16 6" />
        <polyline points="8 6 2 12 8 18" />
      </>
    ),
    music: (
      <>
        <path d="M9 18V5l12-2v13" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </>
    ),
    file: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
        <path d="M14 2v6h6" />
      </>
    ),
  }

  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[icon]}
    </svg>
  )
}

const SOCIAL_LABELS: Record<BioSocialKey, string> = {
  instagram: 'Instagram',
  x: 'X',
  linkedin: 'LinkedIn',
  github: 'GitHub',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  whatsapp: 'WhatsApp',
  email: 'Email',
  telegram: 'Telegram',
}

export default function LinkBioPageView({ bio, mode = 'embedded', onBackToEditor, onCloneToEditor }: Props) {
  const theme = getThemeMeta(bio.theme)
  const accent = /^#[0-9a-fA-F]{6}$/.test(bio.accentColor) ? bio.accentColor : theme.defaultAccent
  const radiusClass =
    bio.buttonStyle === 'pill' ? 'rounded-full' : bio.buttonStyle === 'rounded' ? 'rounded-2xl' : 'rounded-md'

  const displayName = bio.displayName.trim() || 'Your Name'
  const avatarSrc =
    bio.avatarMode === 'upload' && bio.avatarUpload
      ? bio.avatarUpload
      : bio.avatarMode === 'url' && sanitizeSafeUrl(bio.avatarUrl)
        ? sanitizeSafeUrl(bio.avatarUrl)
        : ''

  const enabledLinks = bio.links.filter((l) => l.enabled && l.title.trim() && sanitizeSafeUrl(l.url))
  const socialEntries = (Object.entries(bio.socials) as [BioSocialKey, string | undefined][])
    .map(([key, val]) => ({ key, label: SOCIAL_LABELS[key], url: val ? resolveSocialUrl(key, val) : '' }))
    .filter((item) => item.url !== '')

  function handleSaveContact() {
    const vcf = buildBioVcardString(bio)
    if (!vcf) return
    const slug = (bio.handle || bio.displayName || 'contact')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '')
    const blob = new Blob([vcf], { type: 'text/vcard;charset=utf-8' })
    triggerBlobDownload(blob, `${slug || 'contact'}.vcf`)
  }

  return (
    <div
      className={mode === 'standalone' ? 'min-h-screen w-full px-4 py-10 sm:py-14' : 'min-h-full w-full px-4 py-7'}
      style={{ background: theme.bgCss, color: theme.pageText }}
    >
      {mode === 'standalone' && (onBackToEditor || onCloneToEditor) && (
        <div className="mx-auto mb-6 flex max-w-md items-center justify-between gap-2 rounded-full bg-black/15 px-3.5 py-1.5 text-xs backdrop-blur-md">
          {onBackToEditor ? (
            <button
              type="button"
              onClick={onBackToEditor}
              className="font-semibold underline underline-offset-2 hover:opacity-80"
              style={{ color: theme.pageText }}
            >
              ← Back to Quadra Editor
            </button>
          ) : (
            <span style={{ color: theme.mutedText }}>Quadra Link-in-Bio</span>
          )}
          {onCloneToEditor && (
            <button
              type="button"
              onClick={onCloneToEditor}
              className="rounded-full px-3 py-1 font-semibold"
              style={{ backgroundColor: accent, color: theme.accentText }}
            >
              Remix in Quadra
            </button>
          )}
        </div>
      )}

      <div className="mx-auto w-full max-w-md text-center">
        {/* Avatar */}
        {avatarSrc ? (
          <img
            src={avatarSrc}
            alt={displayName}
            className="mx-auto mb-3.5 size-22 rounded-full object-cover shadow-md"
            style={{ border: `3px solid ${theme.cardBorder}` }}
          />
        ) : (
          <div
            className="mx-auto mb-3.5 flex size-22 items-center justify-center rounded-full font-display text-2xl font-bold shadow-md"
            style={{
              backgroundColor: accent,
              color: theme.accentText,
              border: `3px solid ${theme.cardBorder}`,
            }}
          >
            {bio.avatarMode === 'emoji' && bio.avatarEmoji.trim() ? bio.avatarEmoji.trim() : getBioInitials(displayName)}
          </div>
        )}

        <h2 className="font-display text-xl font-bold leading-tight sm:text-2xl">{displayName}</h2>
        {bio.handle.trim() && (
          <p className="mt-1 text-xs font-semibold sm:text-sm" style={{ color: theme.mutedText }}>
            {bio.handle.trim()}
          </p>
        )}
        {bio.headline.trim() && <p className="mt-2 text-sm font-semibold">{bio.headline.trim()}</p>}
        {bio.bio.trim() && (
          <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed sm:text-sm" style={{ color: theme.mutedText }}>
            {bio.bio.trim()}
          </p>
        )}

        {bio.showSaveContact && (
          <button
            type="button"
            onClick={handleSaveContact}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shadow-xs transition-transform active:scale-95"
            style={{ backgroundColor: accent, color: theme.accentText }}
          >
            Save Contact (.vcf)
          </button>
        )}

        {socialEntries.length > 0 && (
          <div className="mt-4 flex flex-wrap justify-center gap-1.5">
            {socialEntries.map((s) => (
              <a
                key={s.key}
                href={s.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition-transform hover:-translate-y-0.5"
                style={{
                  backgroundColor: theme.cardBg,
                  color: theme.cardText,
                  border: `1px solid ${theme.cardBorder}`,
                }}
              >
                {s.label}
              </a>
            ))}
          </div>
        )}

        {/* Links */}
        <div className="mt-6 space-y-2.5 text-left">
          {enabledLinks.length > 0 ? (
            enabledLinks.map((item) => {
              const safeUrl = sanitizeSafeUrl(item.url)
              return (
                <a
                  key={item.id}
                  href={safeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`group flex items-center gap-3 px-4 py-3 transition-transform hover:-translate-y-0.5 ${radiusClass}`}
                  style={
                    item.featured
                      ? {
                          backgroundColor: accent,
                          color: theme.accentText,
                          border: `1px solid ${accent}`,
                        }
                      : {
                          backgroundColor: theme.cardBg,
                          color: theme.cardText,
                          border: `1px solid ${theme.cardBorder}`,
                        }
                  }
                >
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: item.featured ? 'rgba(255,255,255,0.2)' : 'rgba(127,127,127,0.12)',
                    }}
                  >
                    <LinkIconGlyph icon={item.icon} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold leading-snug">{item.title.trim()}</span>
                    {item.subtitle.trim() && (
                      <span className="mt-0.5 block truncate text-xs opacity-80">{item.subtitle.trim()}</span>
                    )}
                  </span>
                  <span aria-hidden="true" className="text-sm font-bold opacity-70 transition-transform group-hover:translate-x-0.5">
                    ↗
                  </span>
                </a>
              )
            })
          ) : (
            <div
              className={`border border-dashed px-4 py-6 text-center text-xs ${radiusClass}`}
              style={{ borderColor: theme.cardBorder, color: theme.mutedText }}
            >
              Add links on the left to see them appear here.
            </div>
          )}
        </div>

        {!bio.hideBranding && (
          <p className="mt-8 text-[11px] font-medium" style={{ color: theme.mutedText }}>
            Powered by Quadra
          </p>
        )}
      </div>
    </div>
  )
}
