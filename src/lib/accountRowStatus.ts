import type { LedgerAccount } from '../types'
import { formatBillDueDate, isBillDueSoon, type AccountBillRoster } from './accountBillRoster'
import { cardAvailableCredit, cardStatementDue, isCreditCard } from './creditCards'

export interface AccountRowStatus {
  text: string
  /** `attention` wants something done soon; `problem` is already wrong. */
  tone: 'quiet' | 'attention' | 'problem'
}

/**
 * The single most pressing thing about an account, said beside its kind under the name, or null
 * when nothing is. Everything else waits until the account is opened. Nothing read from a balance is said while
 * balances are hidden: "overdrawn" gives away as much as the figure would.
 */
export function accountRowStatus(
  account: LedgerAccount,
  { roster, hideSensitive, today }: { roster?: AccountBillRoster; hideSensitive: boolean; today?: Date },
): AccountRowStatus | null {
  const say = (text: string, tone: AccountRowStatus['tone'] = 'quiet'): AccountRowStatus => ({ text, tone })
  if (account.isArchived) return say('closed')

  if (!hideSensitive) {
    const available = cardAvailableCredit(account)
    if (available !== null && available < 0) return say('over its limit', 'problem')
    if (!isCreditCard(account) && account.remaining <= -0.005) return say('overdrawn', 'problem')
    const statement = cardStatementDue(account)
    if (statement !== null && statement > 0) return say('statement due', 'attention')
  }

  const bills = roster?.active ?? []
  const next = bills[0]?.nextDueDate
  if (isBillDueSoon(next, today)) return say(`bill due ${formatBillDueDate(next)}`, 'attention')
  if (bills.length > 0) return say(bills.length === 1 ? '1 bill' : `${bills.length} bills`)
  return null
}
