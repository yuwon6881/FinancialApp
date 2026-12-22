import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { StabilityIouWithdrawal } from '../../types'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import { cycleMonthLabel, withdrawalPercent } from '../../lib/stabilityIouLabels'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { SectionHeader } from '../ui/SectionHeader'
import { Panel } from '../ui/Panel'

interface EmergencyFundWithdrawalsProps {
  withdrawals: StabilityIouWithdrawal[]
  cycleKey: string
  hideSensitive: boolean
  formatSensitive: (value: number) => ReactNode
  onOpenTransaction?: (withdrawal: StabilityIouWithdrawal) => void
}

/**
 * Each withdrawal still owed on the IOU, oldest first, with how much of it is back. Money goes back
 * to the oldest one first, so the list reads top to bottom in the order it will be cleared. One paid
 * back during this cycle stays in the plan data (its share is part of this cycle's payment) but has
 * nothing left to show here.
 */
export function EmergencyFundWithdrawals({
  withdrawals,
  cycleKey,
  hideSensitive,
  formatSensitive,
  onOpenTransaction,
}: EmergencyFundWithdrawalsProps) {
  const owed = withdrawals.filter(withdrawal => withdrawal.remainingAmount > 0)
  if (owed.length === 0) return null

  return (
    <Panel as="section" aria-labelledby="emergency-fund-withdrawals" className="space-y-3">
      <SectionHeader
        titleId="emergency-fund-withdrawals"
        title="Withdrawals"
        description="Money going in pays back the oldest withdrawal first."
      />
      <ul className="divide-y divide-border/60" aria-label="Withdrawals being put back">
        {owed.map(withdrawal => {
          const back = Math.max(0, withdrawal.originalAmount - withdrawal.remainingAmount)
          const percent = withdrawalPercent(withdrawal.originalAmount, withdrawal.remainingAmount)
          const startsLater = withdrawal.originCycleKey >= cycleKey
          const title = withdrawal.description.trim() || 'Stability fund withdrawal'
          const detail = startsLater
            ? <>First payment {cycleMonthLabel(withdrawal.originCycleKey, 1)} · {formatSensitive(withdrawal.share)} per cycle</>
            : <>{formatSensitive(withdrawal.share)} per cycle · {withdrawal.repaymentCycles === 1 ? '1 cycle' : `${withdrawal.repaymentCycles} cycles`} term</>
          const body = (
            <div className="min-w-0 flex-1 space-y-2 py-3">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <p className="truncate text-body font-medium text-foreground">{title}</p>
                  <p className="mt-0.5 text-caption text-muted-foreground">{formatOccurrenceDate(withdrawal.date)} · {detail}</p>
                </div>
                <p className="shrink-0 text-label tabular-nums text-foreground sm:text-right">
                  {formatSensitive(back)}
                  <span className="text-muted-foreground"> of {formatSensitive(withdrawal.originalAmount)}</span>
                </p>
              </div>
              <Meter
                size="sm"
                percent={percent}
                tone="bg-primary"
                label={hideSensitive ? `${title}: put back progress` : `${title}: ${percent}% put back`}
                valueHidden={hideSensitive}
              />
            </div>
          )
          return (
            <li key={withdrawal.transactionId}>
              {onOpenTransaction ? (
                <Button
                  variant="tertiary"
                  type="button"
                  onClick={() => onOpenTransaction(withdrawal)}
                  aria-label={`Open ${title} in Activity`}
                  className="flex h-auto w-full items-center justify-start gap-3 rounded-none px-0 text-left font-normal hover:bg-transparent"
                >
                  {body}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </Button>
              ) : body}
            </li>
          )
        })}
      </ul>
    </Panel>
  )
}
