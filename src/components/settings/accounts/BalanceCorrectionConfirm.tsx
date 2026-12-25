import type { ReactNode } from 'react'
import type { LedgerAccount } from '../../../types'
import type { LedgerAccountReconcileInput } from '../../../lib/api/accounts'
import { describeCardBalance, isCreditCardKind } from '../../../lib/creditCards'
import { roundMoney } from '../../../lib/money'
import { formatCurrencyVal } from '../../../lib/utils'
import { CustomConfirmModal } from '../../ui/CustomConfirmModal'

export interface PendingBalanceCorrection {
  correction: LedgerAccountReconcileInput
  account: LedgerAccount
  targetBalance: number
  bucketTotal: number
}

/**
 * The last look before one account's balance is corrected: what it was, what it will be, and what
 * that does to its bucket. The page never opens it while balances are hidden.
 */
export function BalanceCorrectionConfirm({ pending, currency, isApplying, onCancel, onConfirm }: {
  pending: PendingBalanceCorrection | null
  currency: string
  isApplying: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <CustomConfirmModal
      isOpen={pending !== null}
      title="Confirm balance correction"
      confirmText="Apply balance correction"
      cancelText="Go back"
      variant="primary"
      message={pending && <CorrectionSummary pending={pending} currency={currency} />}
      onCancel={onCancel}
      onConfirm={onConfirm}
      isConfirming={isApplying}
      confirmingText="Applying..."
    />
  )
}

function CorrectionSummary({ pending, currency }: { pending: PendingBalanceCorrection; currency: string }) {
  const { account, bucketTotal, correction, targetBalance } = pending
  const money = (value: number) => formatCurrencyVal(value, currency)
  const isCard = isCreditCardKind(correction.targets.find(target => target.id === account.id)?.kind)
  const balance = (value: number) => (isCard ? describeCardBalance(value, money) : money(value))
  const newTotal = roundMoney(bucketTotal + targetBalance - account.remaining)
  const change = targetBalance - account.remaining

  return (
    <div className="space-y-3">
      <p>
        The {isCard ? 'card balance on' : 'balance for'} <Strong>{account.name}</Strong> will be corrected
        from <Strong>{balance(account.remaining)}</Strong> to <Strong>{balance(targetBalance)}</Strong>.
      </p>
      <div className="space-y-1.5 rounded-control inset-group p-3 text-label">
        <Line label={`Current ${account.bucket} total`}><Strong>{money(bucketTotal)}</Strong></Line>
        <Line label={`New ${account.bucket} total`}><Strong>{money(newTotal)}</Strong></Line>
        {correction.expectedCommitted !== undefined && (
          <>
            <Line label="Committed (fixed)"><Strong>{money(correction.expectedCommitted)}</Strong></Line>
            <Line label="New free to spend"><Strong>{money(roundMoney(newTotal - correction.expectedCommitted))}</Strong></Line>
          </>
        )}
        <div className="border-t border-foreground/10 pt-1.5">
          <Line label="Adjustment">
            {Math.abs(change) < 0.005 ? <span className="text-muted-foreground">No change</span> : (
              <span className={change > 0 ? 'font-semibold text-accent-ink' : 'font-semibold text-destructive'}>
                {change > 0 ? '+' : '−'}{money(Math.abs(change))}
              </span>
            )}
          </Line>
        </div>
      </div>
    </div>
  )
}

const Strong = ({ children }: { children: ReactNode }) => <span className="font-semibold text-foreground">{children}</span>

const Line = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-3"><span>{label}</span>{children}</div>
)
