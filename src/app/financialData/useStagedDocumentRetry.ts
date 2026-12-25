import { useEffect, useLayoutEffect, useRef } from 'react'
import type { StagedDocumentRetryState } from '../../lib/stagedDocumentRetry'

interface StagedDocumentRetryOptions extends StagedDocumentRetryState {
  /** The outbox queue length. A drain that just finished may have left files behind. */
  pendingCount: number
}

/**
 * Comes back for the documents of transactions that saved while their files did not.
 *
 * Attachments go out right after the transaction does. When the connection drops in between, or the
 * app is closed, the transaction has left the outbox and nothing else would ever ask for the files
 * again: they stayed on the device, and the person had no way to see that.
 */
export function useStagedDocumentRetry(options: StagedDocumentRetryOptions) {
  const { enabled, owner, pendingCount } = options
  const latest = useRef<StagedDocumentRetryState>(options)
  useLayoutEffect(() => { latest.current = options })

  useEffect(() => {
    if (!enabled || !owner) return
    const retry = () => {
      if (document.visibilityState === 'hidden' || navigator.onLine === false) return
      void import('../../lib/stagedDocumentRetry')
        .then(({ retryStagedDocuments }) => retryStagedDocuments(owner, () => latest.current))
        // Quiet on purpose: everything is still on the device and the next signal tries again.
        .catch(() => undefined)
    }
    if (pendingCount === 0) retry()
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', retry)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', retry)
    }
  }, [enabled, owner, pendingCount])
}
