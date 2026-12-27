import type { RecurringPayment } from '../../types'
import { validPayment } from '../../lib/variableBills'
import { formatCurrencyVal } from '../../lib/utils'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { FormField } from '../ui/FormField'
import { formatBillDate } from './formatters'

export function VariableAmount({ bill, date, paid, value, change, currency, id }: {
  bill: RecurringPayment
  date: string
  paid: number
  value: string
  change: (value: string) => void
  currency: string
  id: string
}) {
  const history = Object.entries(bill.recentBills ?? {}).filter(([day]) => day < date)
    .sort(([a], [b]) => b.localeCompare(a))
  const money = (amount: number) => formatCurrencyVal(amount, currency)
  const total = Math.round((Number(value) + paid) * 100) / 100
  const compare = (baseline: number) => {
    const delta = Math.round((total - baseline) * 100) / 100
    return delta === 0 ? 'unchanged' : money(Math.abs(delta)) + (delta > 0 ? ' higher' : ' lower')
  }
  const previous = history[0]
  const average = history.reduce((sum, [, amount]) => sum + amount, 0) / history.length
  return <div className="space-y-2 text-sm">
    <FormField id={id} label={paid ? 'Final payment' : 'Actual bill amount'}
      error={validPayment(value) ? undefined : 'Enter a positive amount with up to two decimal places.'}>
      <SmartAmountInput id={id} value={value} onChange={event => change(event.target.value)} />
    </FormField>
    {validPayment(value) && <div aria-live="polite" className="space-y-1 text-muted-foreground tabular-nums">
      {paid > 0 && <p>Total including earlier payments {money(total)}</p>}
      {previous && <p>Last bill ({formatBillDate(previous[0])}) {money(previous[1])} · {compare(previous[1])}</p>}
      {history.length > 1 && <p>Average of last {history.length} bills {money(average)} · {compare(average)}</p>}
    </div>}
  </div>
}
