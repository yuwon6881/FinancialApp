import React from 'react'
import { ShieldCheck } from 'lucide-react'
import type { StabilityRecovery } from '../../types'
import { Button } from '../ui/Button'
import { NoticeCard } from '../ui/NoticeCard'

interface StabilityTargetClearedNoticeProps {
  recovery: StabilityRecovery | undefined
  /** `yyyy-MM` of the cycle on screen; a dismissal holds for that cycle only. */
  cycleKey: string
  /** Scopes the dismissal, so one account's does not hide another's notice in the same browser. */
  account?: string
  formatSensitive: (value: number) => React.ReactNode
  /** Opens the plan where the Stability target is set. Absent in tests and previews. */
  onChangeTarget?: () => void
}

const DISMISSED_KEY_PREFIX = 'financialapp:stability-target-cleared-dismissed'
const dismissedKeyFor = (account?: string) => account ? `${DISMISSED_KEY_PREFIX}:${account}` : DISMISSED_KEY_PREFIX

function readDismissed(cycleKey: string, account?: string): boolean {
  try {
    return localStorage.getItem(dismissedKeyFor(account)) === cycleKey
  } catch {
    return false
  }
}

function writeDismissed(cycleKey: string, account?: string) {
  try {
    localStorage.setItem(dismissedKeyFor(account), cycleKey)
  } catch {
    // Storage can be unavailable (private mode); the dismissal still holds for this render.
  }
}

/**
 * Reaching the Stability target settles every put-back plan, so the recovery card simply stops
 * appearing. Without a word about it, a plan that ended early reads as one that was lost. This says
 * so once, in the cycle it happened, and points at the target for anyone who wanted a bigger cushion:
 * putting more back above target would only sit idle while the salary share goes elsewhere.
 */
export function StabilityTargetClearedNotice({
  recovery,
  cycleKey,
  account,
  formatSensitive,
  onChangeTarget,
}: StabilityTargetClearedNoticeProps) {
  const [dismissedScope, setDismissedScope] = React.useState<string | null>(null)
  const scope = `${account ?? ''}:${cycleKey}`

  if (!recovery || recovery.isActive || recovery.outstandingShortfall > 0) return null
  // The target can be raised after the fund reached the old one; it has not reached this one.
  if (recovery.target <= 0 || recovery.currentBalance < recovery.target) return null
  const cleared = recovery.clearedAtTargetThisCycle ?? 0
  if (cleared <= 0) return null
  if (dismissedScope === scope || readDismissed(cycleKey, account)) return null

  const dismiss = () => {
    writeDismissed(cycleKey, account)
    setDismissedScope(scope)
  }

  return (
    <NoticeCard
      tone="neutral"
      icon={<ShieldCheck />}
      titleId="stability-target-cleared"
      title="Stability fund back at target"
      description={(
        <>
          It reached its {formatSensitive(recovery.target)} target this cycle, so the{' '}
          {formatSensitive(cleared)} left on your put-back plan no longer needs to go back.
        </>
      )}
      actions={(
        <>
          {/* The row is short on a wide card; keep it on the trailing edge, not stranded left. */}
          <Button variant="tertiary" size="sm" onClick={dismiss} className="sm:ml-auto">
            Dismiss
          </Button>
          {onChangeTarget && (
            <Button variant="secondary" size="sm" onClick={onChangeTarget}>
              Raise target
            </Button>
          )}
        </>
      )}
    />
  )
}
