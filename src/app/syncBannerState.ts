import type { SyncIssue } from '../lib/outboxSync'
import { OFFLINE_SYNC_ISSUE } from '../lib/outboxDrainHelpers'

interface SyncBannerSource {
  activeOps: readonly unknown[]
  isOffline: boolean
  syncIssue: SyncIssue | null
  syncCountdownMs: number
}

/** What the "Sync pending" banner reports, shared by the app shell and the first-run gate. */
export function getSyncBannerState(financial: SyncBannerSource): {
  syncIssue: SyncIssue | null
  retryCountdown: string | undefined
} {
  const syncIssue = financial.activeOps.length > 0
    ? financial.isOffline ? OFFLINE_SYNC_ISSUE : financial.syncIssue
    : null
  const retryCountdown = !financial.isOffline && financial.syncCountdownMs > 0
    ? `Retrying in ${Math.ceil(financial.syncCountdownMs / 1000)}s`
    : undefined
  return { syncIssue, retryCountdown }
}
