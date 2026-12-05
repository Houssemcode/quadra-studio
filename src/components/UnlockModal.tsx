import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { AccessSession } from '../lib/access'

interface Props {
  open: boolean
  initialCode?: string
  onClose: () => void
  onUnlocked: (session: AccessSession) => void
}

export default function UnlockModal({ open, initialCode = '', onClose, onUnlocked }: Props) {
  const [code, setCode] = useState(initialCode)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (initialCode) setCode(initialCode)
  }, [initialCode])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!code.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      })
      const data = (await res.json()) as AccessSession & { error?: string }
      if (!res.ok) {
        setError(data.error ?? 'Could not verify that access code.')
        return
      }
      onUnlocked(data)
      onClose()
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/55 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unlock-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-surface p-5 shadow-2xl ring-1 ring-line sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-block rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold text-brand">
              Quadra Pro & Agency Pass
            </span>
            <h2 id="unlock-modal-title" className="mt-2 font-display text-xl font-bold text-ink">
              Unlock with your pass code
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              Enter your <code className="font-mono font-semibold text-ink">QDR-XXXX-XXXX</code> code (or Admin key) to unlock unlimited links, remove branding, export print-ready Business Cards, and manage client pages.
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

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="quadra-pass-code" className="mb-1.5 block text-xs font-semibold text-ink">
              Pass code or Admin key
            </label>
            <input
              id="quadra-pass-code"
              type="text"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="QDR-7K2M-9X4P"
              className="w-full rounded-xl border border-line bg-subtle/60 px-3.5 py-2.5 font-mono text-sm text-ink placeholder:text-muted/60 focus:border-brand focus:bg-surface focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-bad-bg px-3 py-2 text-xs font-medium text-bad">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-line bg-surface px-4 py-2 text-xs font-semibold text-ink hover:border-ink"
            >
              Stay on Free
            </button>
            <button
              type="submit"
              disabled={!code.trim() || busy}
              className="rounded-xl bg-brand px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
            >
              {busy ? 'Verifying…' : 'Unlock Quadra'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
