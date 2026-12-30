import { BILL_FIELD_GROUPS, COMMITMENT_FIELD_GROUPS, LOAN_FIELD_GROUPS, TRANSACTION_FIELD_GROUPS, withNewestCopy } from './newestCopy'
import type { DispatchResult, QueuedOp } from './outboxTypes'

type Row = Record<string, unknown>

const isRow = (value: unknown): value is Row => Boolean(value && typeof value === 'object' && !Array.isArray(value))

const GROUPS: Partial<Record<QueuedOp['entity'], ReadonlyArray<readonly string[]>>> = {
  transaction: TRANSACTION_FIELD_GROUPS,
  recurringPayment: BILL_FIELD_GROUPS,
  loan: LOAN_FIELD_GROUPS,
  savingsGoal: COMMITMENT_FIELD_GROUPS,
  investmentCashFlow: [['type', 'amount', 'currency', 'toCurrency', 'toAmount']],
}

/** A form writes every cash movement as a plain amount; a saved one is negative when money leaves. */
const signedCashFlow = (row: Row): Row => ({
  ...row,
  amount: Math.abs(Number(row.amount)) * (row.type === 'Deposit' ? 1 : -1),
  ...(row.type === 'Conversion' ? {} : { toCurrency: null, toAmount: null }),
})

/**
 * The answer to a delete, with an edit put back on it that the delete took the place of before it
 * was sent. Without it, Undo brought back the record from before that edit.
 */
export function withUnsentEdit(op: QueuedOp, answer: DispatchResult): DispatchResult {
  const result: unknown = answer
  const edit = op.payload?.unsentEdit
  if (op.type !== 'delete' || !isRow(edit) || !isRow(edit.from) || !isRow(edit.to) || !isRow(result)) return answer
  const isCash = op.entity === 'investmentCashFlow'
  const [from, to] = isCash ? [signedCashFlow(edit.from), signedCashFlow(edit.to)] : [edit.from, edit.to]
  const asLeft = (deleted: Row): Row => ({ ...deleted, ...withNewestCopy(to, from, deleted, GROUPS[op.entity]) })

  if (Array.isArray(result.transactions)) {
    return {
      ...result,
      transactions: result.transactions.map((row: unknown) => isRow(row) && String(row.id) === op.targetId ? asLeft(row) : row),
    } as unknown as DispatchResult
  }
  const row = asLeft(result)
  // A lower target no longer holds everything set aside, and the server lets the rest go.
  if (op.entity === 'savingsGoal' && Number(row.earmarkedAmount) > Number(row.targetAmount)) row.earmarkedAmount = row.targetAmount
  return row as unknown as DispatchResult
}
