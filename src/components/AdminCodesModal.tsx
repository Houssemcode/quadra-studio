import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { isCodeExpired } from '../lib/access'
import type { AccessCodeRecord, PassTier } from '../lib/access'

interface Props {
  open: boolean
  onClose: () => void
}

export default function AdminCodesModal({ open, onClose }: Props) {
  const [codes, setCodes] = useState<AccessCodeRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [label, setLabel] = useState('')
  const [tier, setTier] = useState<PassTier>('pro')
  const [maxPages, setMaxPages] = useState(10)
  const [expiresInDays, setExpiresInDays] = useState<string>('365')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  const fetchCodes = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/admin/codes')
      if (!res.ok) return
      const data = (await res.json()) as { codes?: AccessCodeRecord[] }
      setCodes(data.codes ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) fetchCodes()
  }, [open, fetchCodes])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  async function createCode(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setStatus(null)
    try {
      const days = expiresInDays === 'never' ? null : Number(expiresInDays)
      const res = await fetch('/api/admin/codes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: label.trim() || 'Quadra Member',
          tier,
          maxPages: tier === 'agency' ? maxPages : 1,
          expiresInDays: days,
        }),
      })
      const data = (await res.json()) as { code?: AccessCodeRecord; error?: string }
      if (!res.ok || !data.code) {
        setStatus({ ok: false, text: data.error ?? 'Failed to generate code.' })
        return
      }
      setCodes((prev) => [data.code!, ...prev])
      setLabel('')
      setStatus({ ok: true, text: `Generated ${data.code.code} (${data.code.tier.toUpperCase()})` })
    } catch {
      setStatus({ ok: false, text: 'Network error while generating code.' })
    } finally {
      setBusy(false)
    }
  }

  async function toggleActive(record: AccessCodeRecord) {
    const res = await fetch(`/api/admin/codes/${record.code}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !record.active }),
    })
    if (res.ok) {
      const data = (await res.json()) as { code: AccessCodeRecord }
      setCodes((prev) => prev.map((c) => (c.code === record.code ? data.code : c)))
    }
  }

  async function deleteCode(code: string) {
    const res = await fetch(`/api/admin/codes/${code}`, { method: 'DELETE' })
    if (res.ok) {
      setCodes((prev) => prev.filter((c) => c.code !== code))
    }
  }

  async function copyText(text: string, msg: string) {
    try {
      await navigator.clipboard.writeText(text)
      setStatus({ ok: true, text: msg })
    } catch {
      setStatus({ ok: false, text: 'Could not copy to clipboard.' })
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-codes-title"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-2xl bg-surface shadow-2xl ring-1 ring-line">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="admin-codes-title" className="font-display text-lg font-bold text-ink sm:text-xl">
              Pass Code Manager (Admin)
            </h2>
            <p className="text-xs text-muted">
              Generate unique Pro or Agency codes after payment. Published /u/ pages stay online even if a code expires.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-muted hover:bg-subtle hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {/* Generator Form */}
          <form onSubmit={createCode} className="rounded-xl border border-line bg-subtle/40 p-4 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="new-code-label" className="mb-1 block text-xs font-semibold text-ink">
                  Customer / Print shop name
                </label>
                <input
                  id="new-code-label"
                  type="text"
                  placeholder="e.g. Imprimerie Atlas"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-code-tier" className="mb-1 block text-xs font-semibold text-ink">
                  Pass type
                </label>
                <select
                  id="new-code-tier"
                  value={tier}
                  onChange={(e) => setTier(e.target.value as PassTier)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                >
                  <option value="pro">Pro Pass (Individual · Unlimited links + Cards)</option>
                  <option value="agency">Agency Pass (Print Shop / Designer · Multi-page)</option>
                </select>
              </div>

              <div>
                <label htmlFor="new-code-expiry" className="mb-1 block text-xs font-semibold text-ink">
                  Validity
                </label>
                <select
                  id="new-code-expiry"
                  value={expiresInDays}
                  onChange={(e) => setExpiresInDays(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                >
                  <option value="365">1 Year (Annual Pass)</option>
                  <option value="30">30 Days</option>
                  <option value="never">Lifetime (One-Time)</option>
                </select>
              </div>

              {tier === 'agency' && (
                <div>
                  <label htmlFor="new-code-pages" className="mb-1 block text-xs font-semibold text-ink">
                    Client /u/ pages limit
                  </label>
                  <input
                    id="new-code-pages"
                    type="number"
                    min={2}
                    max={100}
                    value={maxPages}
                    onChange={(e) => setMaxPages(Number(e.target.value))}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs" role="status">
                {status && (
                  <span className={status.ok ? 'font-semibold text-ok' : 'font-semibold text-bad'}>{status.text}</span>
                )}
              </p>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white hover:bg-brand-deep disabled:opacity-50"
              >
                {busy ? 'Generating…' : '+ Generate Pass Code'}
              </button>
            </div>
          </form>

          {/* Existing Codes */}
          <div>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-muted">
              Issued Passes ({codes.length})
            </h3>
            {loading ? (
              <p className="text-xs text-muted">Loading passes…</p>
            ) : codes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-muted">
                No pass codes generated yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {codes.map((c) => {
                  const expired = isCodeExpired(c)
                  const unlockLink = `${window.location.origin}/?code=${c.code}`
                  return (
                    <li
                      key={c.code}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="rounded bg-subtle px-2 py-0.5 font-mono font-bold text-ink">{c.code}</code>
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                            {c.tier === 'agency' ? `Agency (${c.ownedSlugs?.length ?? 0}/${c.maxPages})` : 'Pro'}
                          </span>
                          {!c.active ? (
                            <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[10px] font-bold text-bad">Revoked</span>
                          ) : expired ? (
                            <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[10px] font-bold text-warn">Expired</span>
                          ) : (
                            <span className="rounded-full bg-ok-bg px-2 py-0.5 text-[10px] font-bold text-ok">Active</span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-ink">{c.label}</p>
                        <p className="text-[11px] text-muted">
                          Used {c.useCount}× ·{' '}
                          {c.expiresAt ? `Expires ${new Date(c.expiresAt).toLocaleDateString()}` : 'Lifetime'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyText(c.code, `Copied code ${c.code}`)}
                          className="rounded-lg border border-line bg-subtle/60 px-2.5 py-1 font-semibold text-ink hover:border-ink"
                        >
                          Copy code
                        </button>
                        <button
                          type="button"
                          onClick={() => copyText(unlockLink, `Copied invite link for ${c.label}`)}
                          className="rounded-lg border border-line bg-subtle/60 px-2.5 py-1 font-semibold text-brand hover:border-brand"
                        >
                          Copy link
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleActive(c)}
                          className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-ink"
                        >
                          {c.active ? 'Revoke' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCode(c.code)}
                          className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-muted hover:border-bad hover:text-bad"
                        >
                          Delete
                        </button>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
