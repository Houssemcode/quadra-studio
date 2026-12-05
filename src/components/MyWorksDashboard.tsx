import { useCallback, useEffect, useState } from 'react'
import { canWriteWithSession } from '../lib/access'
import type { AccessSession, PublishedWorkItem, WorkType } from '../lib/access'
import { useQrSvgMarkup, svgStringToPngBlob } from '../hooks/useQrSvgMarkup'
import { triggerBlobDownload } from '../hooks/useQrCode'

interface Props {
  session: AccessSession
  onSessionChange: (next: AccessSession) => void
  onEditWork: (type: WorkType, slug: string) => void
  onRequestRenew: () => void
  onGoToBuilder: (type: WorkType) => void
}

function toSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

export default function MyWorksDashboard({
  session,
  onSessionChange,
  onEditWork,
  onRequestRenew,
  onGoToBuilder,
}: Props) {
  const [works, setWorks] = useState<PublishedWorkItem[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'all' | 'bio' | 'card'>('all')
  const [qrTarget, setQrTarget] = useState<PublishedWorkItem | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<PublishedWorkItem | null>(null)
  const [busyDelete, setBusyDelete] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  const canWrite = canWriteWithSession(session)
  const qrSvg = useQrSvgMarkup(qrTarget?.url ?? '', '#3b33f5', Boolean(qrTarget?.url))

  const fetchWorks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/my-works')
      if (!res.ok) return
      const data = (await res.json()) as { works?: PublishedWorkItem[]; session?: AccessSession }
      setWorks(data.works ?? [])
      if (data.session) onSessionChange(data.session)
    } finally {
      setLoading(false)
    }
  }, [onSessionChange])

  useEffect(() => {
    fetchWorks()
  }, [fetchWorks])

  const bioWorks = works.filter((w) => w.type === 'bio')
  const cardWorks = works.filter((w) => w.type === 'card')
  const visibleWorks = filter === 'bio' ? bioWorks : filter === 'card' ? cardWorks : works

  async function copyUrl(item: PublishedWorkItem) {
    try {
      await navigator.clipboard.writeText(item.url)
      setStatus({ ok: true, text: `Copied ${item.url}` })
    } catch {
      setStatus({ ok: false, text: 'Could not copy to clipboard.' })
    }
  }

  async function downloadQr(format: 'png' | 'svg') {
    if (!qrTarget || !qrSvg) return
    if (format === 'svg') {
      triggerBlobDownload(new Blob([qrSvg], { type: 'image/svg+xml;charset=utf-8' }), `${qrTarget.slug}-qr.svg`)
      return
    }
    const png = await svgStringToPngBlob(qrSvg, 1024, 1024)
    triggerBlobDownload(png, `${qrTarget.slug}-qr.png`)
  }

  async function handleConfirmDelete() {
    if (!confirmDelete || busyDelete) return
    setBusyDelete(true)
    try {
      const res = await fetch(`/api/works/${confirmDelete.type}/${confirmDelete.slug}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as { usedWorks?: number; ownedWorks?: AccessSession['ownedWorks']; error?: string }
      if (!res.ok) {
        setStatus({ ok: false, text: data.error ?? 'Could not delete work.' })
        return
      }
      setWorks((prev) => prev.filter((w) => !(w.type === confirmDelete.type && w.slug === confirmDelete.slug)))
      if (typeof data.usedWorks === 'number' && Array.isArray(data.ownedWorks)) {
        onSessionChange({ ...session, usedWorks: data.usedWorks, ownedWorks: data.ownedWorks })
      }
      setStatus({ ok: true, text: `Deleted /${confirmDelete.type === 'bio' ? 'u' : 'c'}/${confirmDelete.slug} and freed 1 quota slot.` })
      setConfirmDelete(null)
    } finally {
      setBusyDelete(false)
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-3 py-6 sm:px-6 sm:py-8">
      {/* Pass Status Bar */}
      <section className="rounded-2xl bg-surface p-5 shadow-[0_1px_3px_rgba(17,20,38,0.06)] ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl font-bold text-ink">My Works</h2>
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-bold uppercase text-brand">
                {session.tier === 'admin' ? 'Admin' : session.tier === 'agency' ? 'Agency Pass' : 'Pro Pass'}
              </span>
              {session.isExpired ? (
                <span className="rounded-full bg-warn-bg px-2.5 py-0.5 text-xs font-bold text-warn">
                  Expired · Read-Only
                </span>
              ) : (
                <span className="rounded-full bg-ok-bg px-2.5 py-0.5 text-xs font-bold text-ok">Active</span>
              )}
            </div>
            <p className="text-xs text-muted">
              Pass holder: <strong className="text-ink">{session.label || 'Member'}</strong> ·{' '}
              {session.expiresAt ? `Expires ${new Date(session.expiresAt).toLocaleDateString()}` : 'Never expires'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-line bg-subtle/60 px-3.5 py-2 text-right">
              <span className="block text-[11px] font-medium text-muted">Published quota</span>
              <span className="font-display text-base font-bold tabular-nums text-ink">
                {session.tier === 'admin' ? `${works.length} / ∞` : `${session.usedWorks} / ${session.quota}`}
              </span>
            </div>
            {canWrite && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onGoToBuilder('bio')}
                  className="rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-deep"
                >
                  + New Bio
                </button>
                <button
                  type="button"
                  onClick={() => onGoToBuilder('card')}
                  className="rounded-xl border border-ink bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-ink hover:text-surface"
                >
                  + New Card
                </button>
              </div>
            )}
          </div>
        </div>

        {session.isExpired && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/30 bg-warn-bg px-4 py-3 text-xs text-warn">
            <p className="font-medium">
              Your pass has expired. Your published <code className="font-mono">/u/</code> and{' '}
              <code className="font-mono">/c/</code> pages remain live, but editing, publishing, and high-res exports are locked.
            </p>
            <button
              type="button"
              onClick={onRequestRenew}
              className="shrink-0 rounded-lg bg-warn px-3 py-1.5 font-semibold text-white hover:opacity-90"
            >
              Enter Renewed Code
            </button>
          </div>
        )}
      </section>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="Filter works" className="flex gap-1 rounded-xl bg-subtle p-1 ring-1 ring-line/60">
          {(
            [
              { id: 'all', label: `All (${works.length})` },
              { id: 'bio', label: `Link-in-Bio (${bioWorks.length})` },
              { id: 'card', label: `Business Cards (${cardWorks.length})` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={filter === t.id}
              onClick={() => setFilter(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                filter === t.id ? 'bg-surface text-ink shadow-2xs ring-1 ring-line/80' : 'text-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {status && (
          <p role="status" className={`text-xs font-semibold ${status.ok ? 'text-ok' : 'text-bad'}`}>
            {status.text}
          </p>
        )}
      </div>

      {/* Works List */}
      {loading ? (
        <div className="rounded-2xl bg-surface p-8 text-center text-sm text-muted ring-1 ring-line">
          Loading your published works…
        </div>
      ) : visibleWorks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface p-10 text-center">
          <p className="font-display text-base font-bold text-ink">No published works here yet</p>
          <p className="mt-1 text-xs text-muted">
            Design a Link-in-Bio page or Business Card and click Publish to host it at a permanent short URL.
          </p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {visibleWorks.map((item) => {
            const path = `/${item.type === 'bio' ? 'u' : 'c'}/${item.slug}`
            return (
              <li
                key={`${item.type}:${item.slug}`}
                className="flex flex-col justify-between gap-3 rounded-2xl bg-surface p-4 shadow-[0_1px_2px_rgba(17,20,38,0.05)] ring-1 ring-line"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        item.type === 'bio' ? 'bg-brand-soft text-brand' : 'bg-ok-bg text-ok'
                      }`}
                    >
                      {item.type === 'bio' ? 'Link in Bio' : 'Business Card'}
                    </span>
                    <span className="text-[11px] text-muted">
                      Updated {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : '—'}
                    </span>
                  </div>
                  <h3 className="mt-2 truncate font-display text-base font-bold text-ink">{item.title}</h3>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-0.5 inline-block truncate font-mono text-xs text-brand underline underline-offset-2 hover:text-brand-deep"
                  >
                    {path} ↗
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-line/60 pt-3">
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => onEditWork(item.type, item.slug)}
                    className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => copyUrl(item)}
                    className="rounded-lg border border-line bg-subtle/60 px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                  >
                    Copy Link
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrTarget(item)}
                    className="rounded-lg border border-line bg-subtle/60 px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                  >
                    QR Code
                  </button>
                  <button
                    type="button"
                    disabled={!canWrite}
                    onClick={() => setConfirmDelete(item)}
                    className="ml-auto rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-muted hover:border-bad hover:text-bad disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Delete
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {/* QR Quick Download Modal */}
      {qrTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xs rounded-2xl bg-surface p-5 text-center shadow-2xl ring-1 ring-line">
            <h3 className="font-display text-base font-bold text-ink">{qrTarget.title}</h3>
            <p className="mt-0.5 truncate font-mono text-[11px] text-muted">{qrTarget.url}</p>
            <div className="mx-auto my-4 w-48 overflow-hidden rounded-xl bg-white p-2 ring-1 ring-line">
              {qrSvg ? (
                <img src={toSvgDataUrl(qrSvg)} alt="QR code" className="block h-auto w-full" />
              ) : (
                <div className="flex aspect-square items-center justify-center text-xs text-muted">Generating…</div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => downloadQr('png')}
                className="rounded-xl bg-brand px-3 py-2 text-xs font-semibold text-white hover:bg-brand-deep"
              >
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => downloadQr('svg')}
                className="rounded-xl border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:border-ink"
              >
                Download SVG
              </button>
            </div>
            <button
              type="button"
              onClick={() => setQrTarget(null)}
              className="mt-3 text-xs font-semibold text-muted hover:text-ink"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl ring-1 ring-line">
            <h3 className="font-display text-lg font-bold text-ink">Delete published work?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              This will permanently remove{' '}
              <code className="font-mono font-semibold text-ink">
                /{confirmDelete.type === 'bio' ? 'u' : 'c'}/{confirmDelete.slug}
              </code>
              . Any printed QR codes pointing to this URL will stop working, and 1 slot will be freed in your quota.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busyDelete}
                onClick={handleConfirmDelete}
                className="rounded-xl bg-bad px-3.5 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                {busyDelete ? 'Deleting…' : 'Delete permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
