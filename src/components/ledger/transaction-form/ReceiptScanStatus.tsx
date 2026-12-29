import { CheckCircle2, X, AlertCircle } from 'lucide-react'
import { AnimatePresence, m, useReducedMotion } from 'framer-motion'
import { IconButton } from '../../ui/IconButton'

interface ReceiptScanStatusProps {
  showScanBanner: boolean
  setShowScanBanner: (value: boolean) => void
  scanError: string | null
  setScanError: (err: string | null) => void
  successMessage?: string
  /**
   * What the scan could not settle on its own: a foreign total, an unread amount or date, a hard
   * to read receipt. With any of these the banner asks for a check rather than saying all is well.
   */
  notes?: string[]
}

export function ReceiptScanStatus({
  showScanBanner,
  setShowScanBanner,
  scanError,
  setScanError,
  successMessage = 'Receipt scanned — review fields below and edit as needed',
  notes = [],
}: ReceiptScanStatusProps) {
  const reduceMotion = useReducedMotion()
  const needsCheck = notes.length > 0

  return (
    <div className="sm:col-span-2 space-y-2">
      <AnimatePresence>
        {showScanBanner && (
          <m.div
            initial={reduceMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className={needsCheck
              ? 'flex items-start justify-between gap-2 rounded-control bg-amber-500/10 px-3.5 py-2.5 text-amber-700 dark:text-amber-300'
              : 'flex items-start justify-between gap-2 rounded-control bg-emerald-500/10 px-3.5 py-2.5 text-emerald-700 dark:text-emerald-400'}
          >
            {needsCheck ? (
              <div className="min-w-0 break-words text-caption">
                <p className="flex items-center gap-1.5 font-medium">
                  <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                  Receipt scanned. Check before saving:
                </p>
                <ul className="mt-1 space-y-0.5 pl-5">
                  {notes.map(note => <li key={note} className="list-disc">{note}</li>)}
                </ul>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-1.5 break-words text-caption font-medium">
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                {successMessage}
              </div>
            )}
            <IconButton
              type="button"
              onClick={() => setShowScanBanner(false)}
              label="Dismiss receipt scan success"
              className={needsCheck
                ? '-my-2 -mr-2 shrink-0 rounded-full text-amber-700 transition hover:bg-amber-500/10 dark:text-amber-300'
                : '-my-2 -mr-2 shrink-0 rounded-full text-emerald-700 transition hover:bg-emerald-500/10 dark:text-emerald-400'}
            >
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {scanError && (
          <m.div
            initial={reduceMotion ? false : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
            role="alert"
            aria-atomic="true"
            className="flex items-center justify-between gap-2 rounded-control bg-destructive/10 px-3.5 py-2.5 text-caption text-destructive"
          >
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{scanError}</span>
            </div>
            <IconButton
              type="button"
              onClick={() => setScanError(null)}
              label="Dismiss receipt scan error"
              className="-my-2 -mr-2 shrink-0 rounded-full text-destructive transition hover:bg-destructive/10"
            >
              <X className="size-4" aria-hidden="true" />
            </IconButton>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  )
}
