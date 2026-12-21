import type React from 'react'
import { ChevronRight, ShieldAlert } from 'lucide-react'
import type { StabilityRecovery } from '../../types'
import { Button } from '../ui/Button'
import { NoticeCard } from '../ui/NoticeCard'

interface StabilityRecoveryExceptionCardProps {
  recovery: StabilityRecovery | undefined
  formatSensitive: (value: number) => React.ReactNode
  /** Opens Plan → Emergency fund, where the IOU is laid out in full. */
  onOpenEmergencyFund?: () => void
}

/**
 * Today speaks up only while this cycle's emergency-fund payment is still due. Deferred, covered
 * and cleared cycles need nothing from the reader, so they stay on the Emergency fund page.
 */
export function StabilityRecoveryExceptionCard({
  recovery,
  formatSensitive,
  onOpenEmergencyFund,
}: StabilityRecoveryExceptionCardProps) {
  if (!recovery?.isActive || recovery.status !== 'due' || recovery.dueThisCycle <= 0) return null

  return (
    <NoticeCard
      tone="attention"
      icon={<ShieldAlert />}
      titleId="stability-recovery-exception"
      title="Emergency fund payment due"
      description={(
        <>Put back {formatSensitive(recovery.dueThisCycle)} this cycle · {formatSensitive(recovery.outstandingShortfall)} still owed.</>
      )}
      actions={onOpenEmergencyFund && (
        <Button variant="secondary" size="sm" type="button" onClick={onOpenEmergencyFund}>
          View plan
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    />
  )
}
