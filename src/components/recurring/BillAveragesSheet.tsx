import type { ReactNode } from 'react'
import type { RecurringYearProjection } from '../../lib/recurringPayments'
import { BottomSheet } from '../ui/BottomSheet'
import { StatTile } from '../ui/StatTile'
import { StatDistributionBreakdown } from './StatDistributionBreakdown'

interface BillAveragesSheetProps {
  isOpen: boolean
  onClose: () => void
  recurringYear: RecurringYearProjection
  activeCount: number
  totalCount: number
  /** At least one bill's amount varies, so its share of every average is an estimate. */
  includesEstimates: boolean
  isMasked: boolean
  formatSensitive: (value: number) => ReactNode
}

/** What the bills come to over a year: the averages, then each bill's part of the total. */
export function BillAveragesSheet({
  isOpen, onClose, recurringYear, activeCount, totalCount, includesEstimates, isMasked, formatSensitive,
}: BillAveragesSheetProps) {
  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Bill averages"
      description={includesEstimates ? 'Projected totals include estimates for variable bills.' : undefined}
      maxWidthClassName="max-w-lg"
    >
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-4 rounded-control inset-group p-4">
          <StatTile label="Monthly average" value={formatSensitive(recurringYear.total / 12)} />
          <StatTile label="Daily average" value={formatSensitive(recurringYear.total / recurringYear.days)} />
          <StatTile label="Yearly total" value={formatSensitive(recurringYear.total)} />
          <StatTile label="Active bills" value={`${activeCount} / ${totalCount}`} />
        </div>
        <StatDistributionBreakdown
          mode="recurring-annual"
          recurringYear={recurringYear}
          formatSensitive={formatSensitive}
          hideSensitive={isMasked}
        />
      </div>
    </BottomSheet>
  )
}
