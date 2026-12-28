import { describeCardBalance, isCreditCardKind } from '../../../lib/creditCards'
import { roundMoney } from '../../../lib/money'
import type { LedgerAccountKind } from '../../../types'

/** A balance change in words, so no sign has to be read: "RM 50.00 more than RM 1,000.00". */
export function BalanceChangeText({ kind, current, change, money }: {
  kind: LedgerAccountKind
  current: number
  change: number
  money: (value: number) => string
}) {
  const isCard = isCreditCardKind(kind)
  // A card in credit or paid off owes nothing to compare against, so it says where it started.
  if (isCard && roundMoney(current) >= 0) return <>Was {describeCardBalance(current, money)}</>
  // A card's balance falls as more is owed on it.
  const isMore = isCard ? change < 0 : change > 0
  return (
    <>
      <span className="font-semibold text-foreground">{money(Math.abs(change))} {isMore ? 'more' : 'less'}</span>
      {' than '}{isCard ? describeCardBalance(current, money) : money(current)}
    </>
  )
}
