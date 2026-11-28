import type { LedgerAccount } from '../../../types'
import { nearStatementClose } from '../../../lib/cardStatementDates'
import type { TransactionFormState } from './transactionFormReducer'

/**
 * The statement close a form's card purchase sits just before (yyyy-MM-dd), or null when the form
 * is not a purchase on a card with a statement day, or is dated earlier in the period. Only then
 * can the user say the bank posted it on the next statement.
 */
export function formCardStatementClose(
  state: Pick<TransactionFormState, 'transactionType' | 'ledgerCategory' | 'accountId' | 'date'>,
  accounts: ReadonlyArray<LedgerAccount>,
): string | null {
  if (state.transactionType !== 'outflow' || state.ledgerCategory === 'AccountMove' || !state.accountId) return null
  const account = accounts.find(candidate => candidate.id === state.accountId)
  return account ? nearStatementClose(account, state.date) : null
}
