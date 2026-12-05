import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { isCodeExpired } from '../lib/access'
import type { AccessCodeRecord, PassTier, PublishedWorkItem } from '../lib/access'

interface Props {
  open: boolean
  onClose: () => void
}

export default function AdminCodesModal({ open, onClose }: Props) {
  const [tab, setTab] = useState<'passes' | 'works'>('passes')
  const [codes, setCodes] = useState<AccessCodeRecord[]>([])
  const [works, setWorks] = useState<PublishedWorkItem[]>([])
  const [loading, setLoading] = useState(false)
  const [label, setLabel] = useState('')
  const [tier, setTier] = useState<PassTier>('pro')
  const [quota, setQuota] = useState(2)
  const [expiresInDays, setExpiresInDays] = useState<string>('365')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)

  const fetchAll = useCallback(async () => {
    setLoading(true)
    try {
      const [codesRes, worksRes] = await Promise.all([
        fetch('/api/admin/codes'),
        fetch('/api/admin/works'),
      ])
      if (codesRes.ok) {
        const d = (await codesRes.json()) as { codes?: AccessCodeRecord[] }
        setCodes(d.codes ?? [])
      }
      if (worksRes.ok) {
        const w = (await worksRes.json()) as { works?: PublishedWorkItem[] }
        setWorks(w.works ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) fetchAll()
  }, [open, fetchAll])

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
          quota,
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
      setStatus({ ok: true, text: `Generated ${data.code.code} (quota: ${data.code.quota})` })
    } catch {
      setStatus({ ok: false, text: 'Network error while generating code.' })
    } finally {
      setBusy(false)
    }
  }

  async function patchCode(code: string, patch: { active?: boolean; quota?: number; extendDays?: number | null }) {
    const res = await fetch(`/api/admin/codes/${code}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
    if (res.ok) {
      const data = (await res.json()) as { code: AccessCodeRecord }
      setCodes((prev) => prev.map((c) => (c.code === code ? data.code : c)))
    }
  }

  async function deleteCode(code: string) {
    const res = await fetch(`/api/admin/codes/${code}`, { method: 'DELETE' })
    if (res.ok) {
      setCodes((prev) => prev.filter((c) => c.code !== code))
    }
  }

  async function deleteWork(item: PublishedWorkItem) {
    const res = await fetch(`/api/admin/works/${item.type}/${item.slug}`, { method: 'DELETE' })
    if (res.ok) {
      setWorks((prev) => prev.filter((w) => !(w.type === item.type && w.slug === item.slug)))
      fetchAll()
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
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-surface shadow-2xl ring-1 ring-line">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <h2 id="admin-codes-title" className="font-display text-lg font-bold text-ink sm:text-xl">
              Admin Panel
            </h2>
            <p className="text-xs text-muted">
              Manage pass codes, quotas, expirations, and moderate published /u/ & /c/ works.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-subtle p-1 ring-1 ring-line/60">
              <button
                type="button"
                onClick={() => setTab('passes')}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${
                  tab === 'passes' ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink'
                }`}
              >
                Passes ({codes.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('works')}
                className={`rounded-md px-3 py-1 text-xs font-semibold ${
                  tab === 'works' ? 'bg-surface text-ink shadow-2xs' : 'text-muted hover:text-ink'
                }`}
              >
                All Works ({works.length})
              </button>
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
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {tab === 'passes' ? (
            <>
              <form onSubmit={createCode} className="rounded-xl border border-line bg-subtle/40 p-4 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="new-code-label" className="mb-1 block text-xs font-semibold text-ink">
                      Customer / Print shop label
                    </label>
                    <input
                      id="new-code-label"
                      type="text"
                      placeholder="e.g. Karim or Imprimerie El-Amel"
                      value={label}
                      onChange={(e) => setLabel(e.target.value)}
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="new-code-tier" className="mb-1 block text-xs font-semibold text-ink">
                      Pass preset
                    </label>
                    <select
                      id="new-code-tier"
                      value={tier}
                      onChange={(e) => {
                        const t = e.target.value as PassTier
                        setTier(t)
                        setQuota(t === 'agency' ? 20 : 2)
                      }}
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="pro">Pro Pass (Individual · default quota 2)</option>
                      <option value="agency">Agency Pass (Print Shop · default quota 20)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="new-code-expiry" className="mb-1 block text-xs font-semibold text-ink">
                      Expiration
                    </label>
                    <select
                      id="new-code-expiry"
                      value={expiresInDays}
                      onChange={(e) => setExpiresInDays(e.target.value)}
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                    >
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days</option>
                      <option value="365">1 year</option>
                      <option value="never">Never expires (Lifetime)</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="new-code-quota" className="mb-1 block text-xs font-semibold text-ink">
                      Max published works (quota)
                    </label>
                    <input
                      id="new-code-quota"
                      type="number"
                      min={1}
                      max={200}
                      value={quota}
                      onChange={(e) => setQuota(Number(e.target.value))}
                      className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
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

              <div>
                {loading ? (
                  <p className="text-xs text-muted">Loading passes…</p>
                ) : codes.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line p-5 text-center text-xs text-muted">
                    No pass codes generated yet.
                  </p>
                ) : (
                  <ul className="space-y-2.5">
                    {codes.map((c) => {
                      const expired = isCodeExpired(c)
                      const unlockLink = `${window.location.origin}/?code=${c.code}`
                      const used = c.ownedWorks?.length ?? 0
                      return (
                        <li
                          key={c.code}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3.5 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <code className="rounded bg-subtle px-2 py-0.5 font-mono font-bold text-ink">{c.code}</code>
                              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                                {c.tier} · {used} / {c.quota} works
                              </span>
                              {!c.active ? (
                                <span className="rounded-full bg-bad-bg px-2 py-0.5 text-[10px] font-bold text-bad">Revoked</span>
                              ) : expired ? (
                                <span className="rounded-full bg-warn-bg px-2 py-0.5 text-[10px] font-bold text-warn">Expired</span>
                              ) : (
                                <span className="rounded-full bg-ok-bg px-2 py-0.5 text-[10px] font-bold text-ok">Active</span>
                              )}
                            </div>
                            <p className="font-semibold text-ink">{c.label}</p>
                            <p className="text-[11px] text-muted">
                              Used {c.useCount}× ·{' '}
                              {c.expiresAt ? `Expires ${new Date(c.expiresAt).toLocaleDateString()}` : 'Never expires'}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => copyText(c.code, `Copied ${c.code}`)}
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
                              onClick={() => patchCode(c.code, { extendDays: 30 })}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-ink"
                            >
                              +30d
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const nextQ = window.prompt(`New quota for ${c.label} (${c.code}):`, String(c.quota))
                                if (nextQ && Number.isFinite(Number(nextQ))) {
                                  patchCode(c.code, { quota: Number(nextQ) })
                                }
                              }}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-ink"
                            >
                              Quota
                            </button>
                            <button
                              type="button"
                              onClick={() => patchCode(c.code, { active: !c.active })}
                              className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:border-ink"
                            >
                              {c.active ? 'Revoke' : 'Re-enable'}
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
            </>
          ) : (
            <div>
              {works.length === 0 ? (
                <p className="rounded-xl border border-dashed border-line p-6 text-center text-xs text-muted">
                  No published /u/ or /c/ works yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {works.map((w) => (
                    <li
                      key={`${w.type}:${w.slug}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-subtle px-2 py-0.5 text-[10px] font-bold uppercase text-ink">
                            {w.type === 'bio' ? '/u/ Bio' : '/c/ Card'}
                          </span>
                          <span className="font-semibold text-ink">{w.title}</span>
                          {w.ownerLabel && <span className="text-muted">by {w.ownerLabel}</span>}
                        </div>
                        <a
                          href={w.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-block font-mono text-[11px] text-brand underline"
                        >
                          {w.url} ↗
                        </a>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteWork(w)}
                        className="rounded-lg border border-line bg-surface px-2.5 py-1 font-semibold text-bad hover:border-bad"
                      >
                        Delete
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
