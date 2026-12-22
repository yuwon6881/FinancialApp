import type { ReactNode } from 'react'
import type { StabilityRecovery } from '../../types'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { stabilityFundParts } from '../../lib/stabilitySchedule'
import { overflowRedirectLabel, percentReached } from '../../lib/stabilityIouLabels'
import { Button } from '../ui/Button'
import { Panel } from '../ui/Panel'
import { SectionHeader } from '../ui/SectionHeader'
import { SegmentedMeter } from '../ui/SegmentedMeter'

interface EmergencyFundBalancePanelProps {
  recovery: StabilityRecovery
  /** The fund's share of income in percent. */
  sharePercent: number
  overflowRedirect: string | null | undefined
  hideSensitive: boolean
  formatSensitive: (value: number) => ReactNode
  onEditRules?: () => void
  className?: string
}

const OWED_COLOR = 'var(--color-amber-500)'

/** The fund against its target, with the part that is only missing because it was taken out. */
export function EmergencyFundBalancePanel({
  recovery, sharePercent, overflowRedirect, hideSensitive, formatSensitive, onEditRules, className,
}: EmergencyFundBalancePanelProps) {
  const { target, currentBalance: balance } = recovery
  const percent = percentReached(balance, target)
  const parts = stabilityFundParts(recovery)
  const full = target > 0 && balance >= target
  const fundColor = getCategoryChartColor('Stability')

  return (
    <Panel as="section" aria-labelledby="emergency-fund-balance" className={className}>
      <SectionHeader titleId="emergency-fund-balance" title="Fund" />
      <div className="mt-3 space-y-4">
        <div>
          <p className="text-label text-muted-foreground">Balance</p>
          <p className="mt-0.5 text-title tabular-nums text-foreground">{formatSensitive(balance)}</p>
        </div>
        {target > 0 ? (
          <>
            <div className="space-y-2">
              <SegmentedMeter
                total={target}
                label={hideSensitive ? 'Stability fund progress to target' : `${percent}% of target`}
                segments={[
                  { value: parts.balance, color: fundColor, label: 'Balance' },
                  { value: parts.owed, color: OWED_COLOR, label: 'Owed back' },
                ]}
              />
              <p className="flex items-baseline justify-between gap-3 text-caption text-muted-foreground">
                <span>{full ? 'At its target of ' : 'Target '}<span className="tabular-nums">{formatSensitive(target)}</span></span>
                {!hideSensitive && <span className="tabular-nums">{percent}%</span>}
              </p>
            </div>
            {!full && (
              <dl className="space-y-1.5 text-label">
                {parts.owed > 0 && <Row label="Owed back" color={OWED_COLOR} value={formatSensitive(parts.owed)} />}
                <Row label={parts.owed > 0 ? 'Still to save' : 'To your target'} color="color-mix(in srgb, var(--foreground) 16%, transparent)" value={formatSensitive(parts.toSave)} />
              </dl>
            )}
            <p className="text-label text-muted-foreground">
              Once full, your {sharePercent}% share goes to {overflowRedirectLabel(overflowRedirect)}, and anything still owed is cleared.
            </p>
          </>
        ) : (
          <p className="text-label text-muted-foreground">No target set, so the fund keeps its full share.</p>
        )}
        {onEditRules && (
          <div className="flex justify-end">
            <Button variant="tertiary" size="sm" type="button" onClick={onEditRules} className="-mr-2">Edit target and share</Button>
          </div>
        )}
      </div>
    </Panel>
  )
}

function Row({ label, color, value }: { label: string; color: string; value: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden />
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="ml-auto font-medium tabular-nums text-foreground">{value}</dd>
    </div>
  )
}
