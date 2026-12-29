import type { ReactNode } from 'react'
import { ChevronRight, ListFilter } from 'lucide-react'
import type { StabilityIouWithdrawal } from '../../types'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import { cycleMonthLabel, withdrawalPercent } from '../../lib/stabilityIouLabels'
import { Button } from '../ui/Button'
import { Meter } from '../ui/Meter'
import { SectionHeader } from '../ui/SectionHeader'
import { Panel } from '../ui/Panel'

interface EmergencyFundWithdrawalsProps {
  withdrawals: StabilityIouWithdrawal[]
  /** The cycle each one is paid off in at this pace, by transaction id. */
  clearsIn: ReadonlyMap<string, string>
  hideSensitive: boolean
  formatSensitive: (value: number) => ReactNode
  onOpenTransaction?: (withdrawal: StabilityIouWithdrawal) => void
  /** Opens Activity on everything that has moved in and out of the fund since the oldest one. */
  onViewMovements?: () => void
}

/**
 * Each withdrawal still owed on the IOU, oldest first, with how much of it is back. Each follows its
 * own plan, and only what goes in beyond this cycle's payments goes to the oldest. One paid back
 * during this cycle stays in the plan data (its share is part of this cycle's payment) but has
 * nothing left to show here.
 */
export function EmergencyFundWithdrawals({
  withdrawals,
  clearsIn,
  hideSensitive,
  formatSensitive,
  onOpenTransaction,
  onViewMovements,
}: EmergencyFundWithdrawalsProps) {
  const owed = withdrawals.filter(withdrawal => withdrawal.remainingAmount > 0)
  if (owed.length === 0) return null

  return (
    <Panel as="section" aria-labelledby="emergency-fund-withdrawals" className="space-y-3">
      <SectionHeader
        titleId="emergency-fund-withdrawals"
        title="Withdrawals"
        className="items-center"
        actions={onViewMovements && (
          <Button variant="tertiary" size="sm" type="button" onClick={onViewMovements} className="-mr-2">
            <ListFilter className="size-4" aria-hidden />
            View movements
          </Button>
        )}
      />
      {owed.length > 1 && (
        <p className="text-label text-muted-foreground">Each one has its own payment per cycle. Anything extra goes to the oldest first.</p>
      )}
      <ul className="divide-y divide-border/60" aria-label="Withdrawals being put back">
        {owed.map(withdrawal => {
          const back = Math.max(0, withdrawal.originalAmount - withdrawal.remainingAmount)
          const percent = withdrawalPercent(withdrawal.originalAmount, withdrawal.remainingAmount)
          const clears = cycleMonthLabel(clearsIn.get(withdrawal.transactionId))
          const title = withdrawal.description.trim() || 'Stability fund withdrawal'
          const body = (
            <div className="min-w-0 flex-1 space-y-2 py-3">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                <div className="min-w-0">
                  <p className="truncate text-body font-medium text-foreground">{title}</p>
                  <p className="mt-0.5 text-caption text-muted-foreground">Taken {formatOccurrenceDate(withdrawal.date)}{clears && ` · back by ${clears}`}</p>
                </div>
                <p className="shrink-0 text-label tabular-nums text-foreground sm:text-right">
                  {formatSensitive(back)}
                  <span className="text-muted-foreground"> of {formatSensitive(withdrawal.originalAmount)} back</span>
                </p>
              </div>
              <Meter
                size="sm"
                percent={percent}
                tone="bg-emerald-500"
                label={hideSensitive ? `${title}: put back progress` : `${title}: ${percent}% put back`}
                valueHidden={hideSensitive}
              />
              <p className="text-caption text-muted-foreground">
                {formatSensitive(withdrawal.share)} per cycle over {withdrawal.repaymentCycles === 1 ? '1 cycle' : `${withdrawal.repaymentCycles} cycles`}
              </p>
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
