import { useCallback, useEffect, useMemo, useState } from 'react'
import ContentForm from './components/ContentForm'
import StylePanel from './components/StylePanel'
import PreviewSheet from './components/PreviewSheet'
import BatchPanel from './components/BatchPanel'
import HistoryPanel from './components/HistoryPanel'
import BusinessCardStudio from './components/BusinessCardStudio'
import LinkBioStudio from './components/LinkBioStudio'
import LinkBioPageView from './components/LinkBioPageView'
import UnlockModal from './components/UnlockModal'
import AdminCodesModal from './components/AdminCodesModal'
import MyWorksDashboard from './components/MyWorksDashboard'
import { DEFAULT_ACCESS_SESSION } from './lib/access'
import type { AccessSession, WorkType } from './lib/access'
import { DEFAULT_DATA, buildPayload, byteLength, capacityFor, fitsInQr } from './lib/payload'
import type { DataByType, QrType } from './lib/payload'
import { DEFAULT_STYLE, toSafetyInput } from './lib/style'
import type { StyleState } from './lib/style'
import { checkScanSafety } from './lib/scanSafety'
import { usePwaAndTheme } from './hooks/usePwaAndTheme'
import { useMiniQrCode } from './hooks/useQrCode'
import {
  addHistoryEntry,
  loadDraft,
  loadHistory,
  removeHistoryEntry,
  saveDraft,
  saveHistory,
  summarizeQrData,
} from './lib/history'
import type { SavedQrEntry } from './lib/history'
import {
  DEFAULT_BUSINESS_CARD,
  loadCardDraft,
  saveCardDraft,
  splitFullName,
} from './lib/businessCard'
import type { BusinessCardData } from './lib/businessCard'
import {
  DEFAULT_LINK_BIO,
  buildBioShareUrl,
  clearPublishedBio,
  decodeBioFromHash,
  hasBioContent,
  loadBioDraft,
  loadPublishedBio,
  sanitizeSafeUrl,
  saveBioDraft,
  savePublishedBio,
} from './lib/linkBio'
import type { LinkBioData, PublishedBioRecord } from './lib/linkBio'

type WorkspaceMode = 'qr' | 'card' | 'bio' | 'works'

const BASE_WORKSPACES: { id: WorkspaceMode; label: string }[] = [
  { id: 'qr', label: 'QR Studio' },
  { id: 'card', label: 'Business Card' },
  { id: 'bio', label: 'Link in Bio' },
]

export default function App() {
  const initialDraft = useMemo(() => loadDraft(), [])
  const initialCard = useMemo(() => loadCardDraft(), [])
  const initialBio = useMemo(() => loadBioDraft(), [])
  const initialExternalBio = useMemo(
    () => (typeof window !== 'undefined' ? decodeBioFromHash(window.location.hash) : null),
    [],
  )

  const [workspace, setWorkspace] = useState<WorkspaceMode>('qr')
  const [externalBioView, setExternalBioView] = useState<LinkBioData | null>(initialExternalBio)
  const [liveBioPreview, setLiveBioPreview] = useState(false)
  const [session, setSession] = useState<AccessSession>(DEFAULT_ACCESS_SESSION)
  const [unlockModalOpen, setUnlockModalOpen] = useState(false)
  const [adminModalOpen, setAdminModalOpen] = useState(false)
  const [inviteCodePrefill, setInviteCodePrefill] = useState('')
  const [editingBioSlug, setEditingBioSlug] = useState<string | null>(null)
  const [editingCardSlug, setEditingCardSlug] = useState<string | null>(null)
  const [hostedCardUrl, setHostedCardUrl] = useState('')

  useEffect(() => {
    fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: AccessSession | null) => {
        if (data && typeof data.tier === 'string') setSession(data)
      })
      .catch(() => {
        // Running offline or without Worker API
      })

    const params = new URLSearchParams(window.location.search)
    const codeParam = params.get('code')
    if (codeParam) {
      setInviteCodePrefill(codeParam)
      setUnlockModalOpen(true)
      params.delete('code')
      const qs = params.toString()
      window.history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash)
    }
  }, [])

  const handleLogout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined)
    setSession((prev) => ({
      ...DEFAULT_ACCESS_SESSION,
      authEnabled: prev.authEnabled,
    }))
    setEditingBioSlug(null)
    setEditingCardSlug(null)
    setWorkspace((prev) => (prev === 'works' ? 'qr' : prev))
  }, [])

  const handleEditWork = useCallback(async (workType: WorkType, slug: string) => {
    const res = await fetch(`/api/works/${workType}/${slug}`)
    if (!res.ok) return
    const loaded = (await res.json()) as {
      type: WorkType
      slug: string
      url: string
      bio?: LinkBioData
      card?: BusinessCardData
    }
    if (loaded.type === 'bio' && loaded.bio) {
      setBio(loaded.bio)
      setEditingBioSlug(loaded.slug)
      setPublishedBio({ slug: loaded.slug, url: loaded.url, editToken: '' })
      setWorkspace('bio')
    } else if (loaded.type === 'card' && loaded.card) {
      setCard(loaded.card)
      setEditingCardSlug(loaded.slug)
      setHostedCardUrl(loaded.url)
      setWorkspace('card')
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  // QR Studio state
  const [type, setType] = useState<QrType>(() => initialDraft?.type ?? 'url')
  const [data, setData] = useState<DataByType>(() => initialDraft?.data ?? DEFAULT_DATA)
  const [style, setStyle] = useState<StyleState>(() => initialDraft?.style ?? DEFAULT_STYLE)
  const [caption, setCaption] = useState<string>(() => initialDraft?.caption ?? '')
  const [subcaption, setSubcaption] = useState<string>(() => initialDraft?.subcaption ?? '')
  const [history, setHistory] = useState<SavedQrEntry[]>(() => loadHistory())

  // Business Card & Link-in-Bio state
  const [card, setCard] = useState<BusinessCardData>(() => initialCard ?? DEFAULT_BUSINESS_CARD)
  const [bio, setBio] = useState<LinkBioData>(() => initialBio ?? DEFAULT_LINK_BIO)
  const [publishedBio, setPublishedBio] = useState<PublishedBioRecord | null>(() => loadPublishedBio())

  const handlePublishedChange = useCallback((next: PublishedBioRecord | null) => {
    setPublishedBio(next)
    if (next) {
      savePublishedBio(next)
    } else {
      clearPublishedBio()
    }
  }, [])

  useEffect(() => {
    saveDraft({ type, data, style, caption, subcaption })
  }, [type, data, style, caption, subcaption])

  useEffect(() => {
    saveCardDraft(card)
  }, [card])

  useEffect(() => {
    saveBioDraft(bio)
  }, [bio])

  useEffect(() => {
    const onHashChange = () => {
      setExternalBioView(decodeBioFromHash(window.location.hash))
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const patchData = useCallback(<T extends QrType>(t: T, patch: Partial<DataByType[T]>) => {
    setData((prev) => ({ ...prev, [t]: { ...prev[t], ...patch } }))
  }, [])

  const patchStyle = useCallback((patch: Partial<StyleState>) => {
    setStyle((prev) => ({ ...prev, ...patch }))
  }, [])

  const payload = useMemo(() => buildPayload(type, data[type]), [type, data])

  const { value, problem } = useMemo(() => {
    if (payload.problem || !payload.value) return payload
    if (!fitsInQr(payload.value, style.errorCorrection)) {
      return {
        value: '',
        problem: `This is too long for a QR code at this error correction level (${byteLength(payload.value)} of ${capacityFor(style.errorCorrection)} bytes). Shorten it, or lower the error correction under Scanning.`,
      }
    }
    return payload
  }, [payload, style.errorCorrection])

  const warnings = useMemo(() => checkScanSafety(toSafetyInput(style)), [style])

  const recordHistory = useCallback(() => {
    if (!value || problem) return
    setHistory((prev) => {
      const next = addHistoryEntry(prev, {
        label: summarizeQrData(type, data, caption),
        type,
        typeData: data[type],
        style,
        caption,
        subcaption,
      })
      saveHistory(next)
      return next
    })
  }, [value, problem, type, data, caption, subcaption, style])

  const handleSelectHistory = useCallback((entry: SavedQrEntry) => {
    setType(entry.type)
    setData((prev) => ({ ...prev, [entry.type]: entry.typeData }))
    setStyle(entry.style)
    setCaption(entry.caption)
    setSubcaption(entry.subcaption ?? '')
  }, [])

  const handleRemoveHistory = useCallback((id: string) => {
    setHistory((prev) => {
      const next = removeHistoryEntry(prev, id)
      saveHistory(next)
      return next
    })
  }, [])

  const handleClearHistory = useCallback(() => {
    setHistory([])
    saveHistory([])
  }, [])

  const loadSampleQr = useCallback(() => {
    setType('url')
    setData((prev) => ({ ...prev, url: { url: 'https://github.com/Houssemcode' } }))
    setStyle((prev) => ({
      ...prev,
      dotShape: 'rounded',
      eyeFrameShape: 'extra-rounded',
      eyeDotShape: 'dot',
      color: '#3b33f5',
      frameStyle: 'pill',
    }))
    setCaption('SCAN ME')
    setSubcaption('github.com/Houssemcode')
  }, [])

  const resetAllQr = useCallback(() => {
    setType('url')
    setData(DEFAULT_DATA)
    setStyle(DEFAULT_STYLE)
    setCaption('')
    setSubcaption('')
  }, [])

  const linkBioShareUrl = useMemo(() => {
    const custom = sanitizeSafeUrl(bio.customHostedUrl)
    if (custom) return custom
    if (publishedBio?.url) return publishedBio.url
    if (!hasBioContent(bio) || typeof window === 'undefined') return ''
    return buildBioShareUrl(bio, `${window.location.origin}${window.location.pathname}`)
  }, [bio, publishedBio])

  const openPayloadInQrStudio = useCallback(
    (payloadText: string, label: string) => {
      if (payloadText.startsWith('BEGIN:VCARD')) {
        const { firstName, lastName } = splitFullName(card.fullName)
        setType('vcard')
        setData((prev) => ({
          ...prev,
          vcard: {
            ...prev.vcard,
            firstName,
            lastName,
            organization: card.company,
            jobTitle: card.jobTitle,
            mobile: card.phone,
            email: card.email,
            website: card.website,
            city: card.location,
            note: card.tagline,
          },
        }))
        setCaption(label)
        setSubcaption('Save contact')
      } else {
        setType('url')
        setData((prev) => ({ ...prev, url: { url: payloadText } }))
        setCaption(label)
        setSubcaption('')
      }
      setWorkspace('qr')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    },
    [card],
  )

  const createBusinessCardFromBio = useCallback(() => {
    setCard((prev) => ({
      ...prev,
      fullName: prev.fullName || bio.displayName,
      jobTitle: prev.jobTitle || bio.headline,
      company: prev.company || bio.contactOrg,
      email: prev.email || bio.contactEmail || bio.socials.email || '',
      phone: prev.phone || bio.contactPhone || '',
      qrMode: 'linkbio',
      backHeadline: prev.backHeadline || 'Scan for my links',
    }))
    setWorkspace('card')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [bio])

  const { theme, toggleTheme, isOnline, canInstall, promptInstall } = usePwaAndTheme()
  const hasReadyCode = Boolean(value && !problem)
  const miniQrRef = useMiniQrCode(value, style, hasReadyCode && workspace === 'qr')
  const currentSummary = useMemo(() => summarizeQrData(type, data, caption), [type, data, caption])

  // Public standalone Link-in-Bio page viewer (from #bio= share link or Live Preview button)
  if (externalBioView) {
    return (
      <LinkBioPageView
        bio={externalBioView}
        mode="standalone"
        onCloneToEditor={() => {
          setBio(externalBioView)
          setExternalBioView(null)
          setWorkspace('bio')
          window.history.replaceState(null, '', window.location.pathname + window.location.search)
        }}
      />
    )
  }

  if (liveBioPreview) {
    return (
      <LinkBioPageView
        bio={bio}
        mode="standalone"
        onBackToEditor={() => setLiveBioPreview(false)}
      />
    )
  }

  return (
    <div className={`min-h-screen overflow-x-clip ${workspace === 'qr' ? 'pb-24 lg:pb-0' : ''}`}>
      <header className="no-print sticky top-0 z-20 border-b border-line/80 bg-surface/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-6 sm:py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              aria-hidden="true"
              className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-brand text-white shadow-xs sm:size-9"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="3" height="3" rx="0.5" />
                <rect x="18" y="18" width="3" height="3" rx="0.5" />
              </svg>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="font-display text-lg font-bold tracking-tight text-ink sm:text-2xl">Quadra</h1>
                {isOnline ? (
                  <span className="hidden rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand xl:inline-block">
                    100% Client-Side · Offline Ready
                  </span>
                ) : (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1 rounded-full bg-ok-bg px-2 py-0.5 text-[10px] font-semibold text-ok sm:text-[11px]"
                  >
                    <span className="size-1.5 rounded-full bg-ok" aria-hidden="true" />
                    Offline
                  </span>
                )}
              </div>
              <p className="hidden text-xs text-muted lg:block">
                QR codes, print-ready business cards & link-in-bio pages · Nothing leaves your browser
              </p>
            </div>
          </div>

          {/* Desktop Workspace Switcher */}
          <nav
            aria-label="Quadra workspace tools"
            className="order-3 flex w-full gap-1 rounded-xl bg-subtle p-1 ring-1 ring-line/60 md:order-2 md:w-auto"
          >
            {(session.authenticated
              ? [...BASE_WORKSPACES, { id: 'works' as WorkspaceMode, label: 'My Works' }]
              : BASE_WORKSPACES
            ).map((w) => {
              const active = w.id === workspace
              return (
                <button
                  key={w.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setWorkspace(w.id)}
                  className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all md:flex-initial ${
                    active ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
                  }`}
                >
                  {w.label}
                </button>
              )
            })}
          </nav>

          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:gap-2 md:order-3">
            {canInstall && (
              <button
                type="button"
                onClick={promptInstall}
                className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-brand-deep sm:px-3"
              >
                Install
              </button>
            )}
            {session.tier === 'admin' ? (
              <>
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(true)}
                  className="rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-brand-deep sm:px-3"
                >
                  Pass Codes
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted hover:border-ink hover:text-ink"
                >
                  Sign out
                </button>
              </>
            ) : session.authenticated ? (
              <>
                <button
                  type="button"
                  onClick={() => setWorkspace('works')}
                  className={`hidden rounded-lg px-2.5 py-1 text-xs font-semibold sm:inline-block ${
                    session.isExpired ? 'bg-warn-bg text-warn' : 'bg-ok-bg text-ok'
                  }`}
                >
                  {session.isExpired
                    ? 'Expired (Read-Only)'
                    : `${session.tier === 'agency' ? 'Agency' : 'Pro'} (${session.usedWorks}/${session.quota})`}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted hover:border-ink hover:text-ink"
                >
                  Sign out
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setUnlockModalOpen(true)}
                className="rounded-lg border border-brand/40 bg-brand-soft px-2.5 py-1.5 text-xs font-semibold text-brand transition-colors hover:bg-brand hover:text-white sm:px-3"
              >
                Unlock Pro
              </button>
            )}
            {workspace === 'qr' && (
              <>
                <button
                  type="button"
                  onClick={loadSampleQr}
                  className="rounded-lg border border-line bg-subtle/70 px-2.5 py-1.5 text-xs font-semibold text-ink transition-colors hover:border-brand hover:bg-surface hover:text-brand sm:px-3"
                >
                  <span className="sm:hidden">Sample</span>
                  <span className="hidden sm:inline">Try sample QR</span>
                </button>
                <button
                  type="button"
                  onClick={resetAllQr}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:border-ink hover:text-ink sm:px-3"
                >
                  <span className="sm:hidden">Reset</span>
                  <span className="hidden sm:inline">Start over</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="flex size-8 items-center justify-center rounded-lg border border-line bg-subtle/70 text-ink transition-colors hover:border-ink hover:bg-surface sm:size-8.5"
            >
              {theme === 'dark' ? (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          </div>
        </div>
      </header>

      {workspace === 'qr' && (
        <>
          <main className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] items-start gap-5 px-3 py-5 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-8">
            <div className="no-print min-w-0 space-y-5 sm:space-y-6 lg:col-start-1 lg:row-start-1">
              <ContentForm
                type={type}
                data={data}
                payloadValue={value}
                errorCorrection={style.errorCorrection}
                onTypeChange={setType}
                onPatch={patchData}
              />
              <StylePanel
                style={style}
                caption={caption}
                subcaption={subcaption}
                onCaptionChange={setCaption}
                onSubcaptionChange={setSubcaption}
                onPatch={patchStyle}
                onReset={() => {
                  setStyle(DEFAULT_STYLE)
                  setCaption('')
                  setSubcaption('')
                }}
              />
              <BatchPanel style={style} defaultTitle={caption} subcaption={subcaption} />
              <HistoryPanel
                entries={history}
                onSelect={handleSelectHistory}
                onRemove={handleRemoveHistory}
                onClear={handleClearHistory}
              />
            </div>

            <div className="min-w-0 lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
              <PreviewSheet
                value={value}
                problem={problem}
                style={style}
                warnings={warnings}
                fileBase={`qr-${type}`}
                caption={caption}
                subcaption={subcaption}
                onCaptionChange={setCaption}
                onSubcaptionChange={setSubcaption}
                onRecordHistory={recordHistory}
              />
            </div>
          </main>

          {/* Sticky mobile dock with live mini QR thumbnail so phone users see changes in real time */}
          <div className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(17,20,38,0.1)] backdrop-blur-md lg:hidden">
            <div className="mx-auto flex max-w-lg items-center justify-between gap-2.5">
              <a href="#preview-sheet" className="flex min-w-0 flex-1 items-center gap-2.5">
                <div
                  className={`flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg ring-1 ring-line ${
                    hasReadyCode ? 'bg-white' : 'bg-subtle opacity-70'
                  }`}
                >
                  <div
                    ref={miniQrRef}
                    aria-hidden="true"
                    className={`qr-slot size-full ${hasReadyCode ? '' : 'hidden'}`}
                  />
                  {!hasReadyCode && (
                    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="text-muted" fill="currentColor">
                      <rect x="3" y="3" width="7" height="7" rx="1.5" />
                      <rect x="14" y="3" width="7" height="7" rx="1.5" />
                      <rect x="3" y="14" width="7" height="7" rx="1.5" />
                      <rect x="14" y="14" width="3" height="3" />
                    </svg>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${hasReadyCode ? 'bg-ok' : 'bg-line'}`}
                    />
                    <p className="truncate text-xs font-semibold text-ink">
                      {hasReadyCode ? currentSummary : 'Step 1: Enter content above'}
                    </p>
                  </div>
                  <p className="truncate text-[11px] text-muted">
                    {hasReadyCode ? 'Live preview · Tap to export PNG/SVG' : problem ?? 'Waiting for input'}
                  </p>
                </div>
              </a>
              <a
                href="#preview-sheet"
                className="shrink-0 rounded-xl bg-brand px-3.5 py-2.5 text-xs font-semibold text-white shadow-2xs transition-colors hover:bg-brand-deep active:scale-95"
              >
                Export ↓
              </a>
            </div>
          </div>
        </>
      )}

      {workspace === 'card' && (
        <main>
          <BusinessCardStudio
            card={card}
            linkBioShareUrl={linkBioShareUrl}
            session={session}
            editingSlug={editingCardSlug}
            hostedUrl={hostedCardUrl}
            onSessionChange={setSession}
            onPublishedCard={(slug, url) => {
              setEditingCardSlug(slug)
              setHostedCardUrl(url)
            }}
            onCancelEdit={() => {
              setEditingCardSlug(null)
              setHostedCardUrl('')
            }}
            onRequestUnlock={() => setUnlockModalOpen(true)}
            onChange={setCard}
            onOpenInQrStudio={openPayloadInQrStudio}
            onGoToLinkBio={() => setWorkspace('bio')}
          />
        </main>
      )}

      {workspace === 'bio' && (
        <main>
          <LinkBioStudio
            bio={bio}
            shareUrl={linkBioShareUrl}
            published={publishedBio}
            editingSlug={editingBioSlug}
            session={session}
            onSessionChange={setSession}
            onCancelEdit={() => setEditingBioSlug(null)}
            onRequestUnlock={() => setUnlockModalOpen(true)}
            onPublishedChange={(next) => {
              handlePublishedChange(next)
              if (next) setEditingBioSlug(next.slug)
            }}
            onChange={setBio}
            onPreviewFullScreen={() => setLiveBioPreview(true)}
            onOpenInQrStudio={openPayloadInQrStudio}
            onCreateBusinessCardFromBio={createBusinessCardFromBio}
          />
        </main>
      )}

      {workspace === 'works' && (
        <main>
          <MyWorksDashboard
            session={session}
            onSessionChange={setSession}
            onEditWork={handleEditWork}
            onRequestRenew={() => setUnlockModalOpen(true)}
            onGoToBuilder={(t) => {
              if (t === 'bio') {
                setEditingBioSlug(null)
                setWorkspace('bio')
              } else {
                setEditingCardSlug(null)
                setWorkspace('card')
              }
            }}
          />
        </main>
      )}

      <UnlockModal
        open={unlockModalOpen}
        initialCode={inviteCodePrefill}
        onClose={() => setUnlockModalOpen(false)}
        onUnlocked={(nextSession) => setSession(nextSession)}
      />
      <AdminCodesModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
      />

      <footer className="no-print mx-auto max-w-6xl border-t border-line/70 px-4 py-8 text-xs text-muted sm:px-6 sm:text-sm">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p>
            100% static and client-side. Your QR codes, business cards and link-in-bio pages stay in your browser.
          </p>
          <p className="shrink-0">
            Created by{' '}
            <a
              href="https://github.com/Houssemcode"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-ink underline underline-offset-2 hover:text-brand"
            >
              Houssem Eddine Saifi
            </a>
          </p>
        </div>
      </footer>
    </div>
  )
}
