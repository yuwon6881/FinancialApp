import type { ReactNode } from 'react'
import { formatCurrencyVal } from '../../lib/utils'
import { Button } from '../ui/Button'

function Gap({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-3 py-2">
      <span className="mr-auto min-w-0 flex-[1_1_12rem] text-label text-muted-foreground">{children}</span>
      {action}
    </li>
  )
}

/**
 * What these balances leave out. Blank income or spending is unknown, not zero, and pay that has
 * not arrived would otherwise make the forecast look one salary short without saying why.
 */
export function ForecastGaps({ incomeKnown, everydaySpendingIncluded, latePay, currency, onAddAmounts, onCountPay }: {
  incomeKnown: boolean
  everydaySpendingIncluded: boolean
  /** The pay this cycle is still waiting for, or null. */
  latePay: number | null
  currency: string
  /** Omitted while amounts are hidden, when neither can be edited. */
  onAddAmounts?: () => void
  onCountPay: () => void
}) {
  const missing = !incomeKnown && !everydaySpendingIncluded
    ? 'Income and everyday spending aren’t counted yet.'
    : !incomeKnown ? 'Income isn’t counted yet.'
      : !everydaySpendingIncluded ? 'Everyday spending isn’t counted yet.' : null
  if (!missing && latePay === null) return null
  return (
    <ul aria-label="Not counted yet" className="divide-y divide-foreground/10 rounded-control inset-group">
      {missing && (
        <Gap action={onAddAmounts && <Button type="button" variant="secondary" size="sm" onClick={onAddAmounts}>Add</Button>}>
          {missing}
        </Gap>
      )}
      {latePay !== null && (
        <Gap action={<Button type="button" variant="secondary" size="sm" onClick={onCountPay}>Count {formatCurrencyVal(latePay, currency)}</Button>}>
          This cycle’s pay isn’t recorded yet, so it isn’t counted.
        </Gap>
      )}
    </ul>
  )
}
