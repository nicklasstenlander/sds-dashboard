import { useEffect, useRef, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'

interface ConfirmDialogProps {
  title: string
  children?: ReactNode
  confirmLabel: string
  busy?: boolean
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}

/** Bekräftelse för åtgärder som inte går att ångra. Avbryt har fokus från start. */
export function ConfirmDialog({ title, children, confirmLabel, busy = false, error, onConfirm, onCancel }: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirm-dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) onCancel()
      }}
      className="card !m-auto w-[calc(100%-2rem)] max-w-md p-6 backdrop:bg-black/40"
    >
      <h2 id="confirm-dialog-title" className="break-words text-lg font-bold text-brand-dark">{title}</h2>
      <div className="mt-2 text-sm text-slate-600">{children}</div>
      {error && <p role="alert" className="mt-3 text-sm font-medium text-status-critical">{error}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button
          type="button"
          autoFocus
          onClick={onCancel}
          disabled={busy}
          className="min-h-[44px] rounded-full border border-slate-200 px-5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-dark disabled:opacity-50"
        >
          Avbryt
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-brand-accentDark px-5 text-sm font-semibold text-white transition-colors hover:bg-[#a82d5c] disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {confirmLabel}
        </button>
      </div>
    </dialog>
  )
}
