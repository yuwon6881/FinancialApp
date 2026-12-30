// Optimistic projection of the four bucket rows the server generates for income.
//
// Saving a salary is the one ledger mutation that creates rows the client never authored:
// `TransactionPersistenceService.AddIncomeSplitTransactions` writes an Essentials/Growth/
// Stability/Rewards transfer beside the income row. Without this, every other mutation
// appeared instantly while a salary sat alone until the post-sync reload dropped four rows
// in — the one entry where the offline queue looked broken.
//
// The cent allocation, ids, descriptions and categories mirror that method exactly, so the
// projected rows are identical to the ones that replace them on reconcile. A plain `Income`
// row is split by the stored plan (the form encodes anything else, an accepted emergency-fund
// top-up included, as `IncomeSplit:` percentages); only a server-side clamp of a proposed
// split — an offline replay against a balance that has since moved — can shift them, and the
// refresh corrects that the same way it corrects every other projection.

import type { LedgerAccount, Transaction } from '../types'

/** Same order as `FinancialConstants.BudgetCategories` and the `IncomeSplit:` spec. */
const BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards']

export interface IncomeAllocations {
  essentialsAlloc: number
  growthAlloc: number
  stabilityAlloc: number
  rewardsAlloc: number
}

/** The shares a saved income row will be split by, or `null` when it generates no rows. */
function resolveIncomeSplitShares(
  transaction: Pick<Transaction, 'ledgerCategory' | 'amount' | 'stabilityRecoveryTopUpAmount'>,
  allocations: IncomeAllocations | undefined,
): number[] | null {
  const { ledgerCategory, amount } = transaction
  if (!(amount > 0)) return null

  const shares = ledgerCategory?.startsWith('IncomeSplit:')
    ? ledgerCategory.slice(12).split(',').map(Number)
    : ledgerCategory === 'Income' && allocations
      ? resolveExplicitRecoveryShares(transaction, allocations)
      : null
  if (!shares || shares.length !== 4) return null
  return shares.some(share => share > 0) ? shares : null
}

function resolveExplicitRecoveryShares(
  transaction: Pick<Transaction, 'amount' | 'stabilityRecoveryTopUpAmount'>,
  allocations: IncomeAllocations,
): number[] {
  const shares = [
    allocations.essentialsAlloc,
    allocations.growthAlloc,
    allocations.stabilityAlloc,
    allocations.rewardsAlloc,
  ]
  const topUp = Math.max(0, transaction.stabilityRecoveryTopUpAmount ?? 0)
  const otherTotal = shares[0] + shares[1] + shares[3]
  if (!(topUp > 0) || !(transaction.amount > 0) || !(otherTotal > 0)) return shares

  const movedShare = Math.min(topUp / transaction.amount, otherTotal)
  for (const index of [0, 1, 3]) shares[index] -= movedShare * (shares[index] / otherTotal)
  shares[2] += movedShare
  return shares
}

export function getIncomeSplitAmounts(
  transaction: Pick<Transaction, 'ledgerCategory' | 'amount' | 'stabilityRecoveryTopUpAmount'>,
  allocations: IncomeAllocations | undefined,
) {
  const shares = resolveIncomeSplitShares(transaction, allocations)?.map(share => share > 0 ? share : 0)
  const shareTotal = shares?.reduce((sum, share) => sum + share, 0) ?? 0
  if (!shares || !(shareTotal > 0)) return []

  // Largest-remainder allocation in integer cents, as the server does. Rounding each bucket on
  // its own would leave the four rows adding up to a cent more or less than the salary.
  const totalCents = Math.round(transaction.amount * 100)
  const exact = shares.map(share => (totalCents * share) / shareTotal)
  const cents = exact.map(Math.floor)
  const byRemainder = cents
    .map((_, index) => index)
    .sort((left, right) => (exact[right] - cents[right]) - (exact[left] - cents[left]) || left - right)
  const remaining = totalCents - cents.reduce((sum, value) => sum + value, 0)
  for (let i = 0; i < remaining; i += 1) cents[byRemainder[i % 4]] += 1

  return BUCKETS.map((bucket, index) => ({ bucket, amount: cents[index] / 100 }))
}

/**
 * The bucket rows a saved income transaction will generate, or `[]` when it generates none
 * (an expense, a zero split, or a plain `Income` saved before any plan was loaded).
 */
export function buildIncomeSplitRows(
  transaction: Pick<Transaction, 'id' | 'date' | 'postedAt' | 'description' | 'ledgerCategory' | 'amount' | 'stabilityRecoveryTopUpAmount' | 'splitAccountIds'>,
  allocations: IncomeAllocations | undefined,
  previousAccountIdByBucket?: Readonly<Record<string, string | undefined>>,
): Transaction[] {
  const split = getIncomeSplitAmounts(transaction, allocations)
  // Deliberately do not copy stabilityReloadIntent: generated children are positive credits, never
  // drawdowns, and the replay groups the Stability child with its income parent.
  return split.flatMap(({ bucket, amount }) => amount <= 0 ? [] : [{
    id: `${transaction.id}-split-${bucket}`,
    date: transaction.date,
    postedAt: transaction.postedAt,
    description: `[Split: ${bucket}] ${transaction.description}`,
    category: 'Transfer',
    ledgerCategory: `Transfer:Income->${bucket}`,
    amount,
    excludeFromAutocomplete: true,
    // splitAccountIds only ever arrives on a create/update request — the list DTO does not carry
    // it — so re-deriving children for a saved row falls back to the account each child already
    // had. The server only rewrites the child's date on a move, and dropping the account here made
    // every receiving account's balance dip until the next refresh put it back.
    accountId: transaction.splitAccountIds?.[bucket] ?? previousAccountIdByBucket?.[bucket],
  }])
}

/**
 * The parent a generated bucket row belongs to, or null for an ordinary row. Split ids are minted
 * as `${parentId}-split-${bucket}` above, so this module owns reading them back apart.
 */
export function splitParentId(transactionId: string): string | null {
  const splitMarker = transactionId.indexOf('-split-')
  return splitMarker < 0 ? null : transactionId.slice(0, splitMarker)
}

/**
 * A salary together with the account each of its buckets was paid into, which the server asks for
 * whenever it records or changes one. The saved row carries no accounts itself, only its bucket rows
 * do, so a copy kept for an Undo has to collect them or that Undo is refused. A bucket that received
 * nothing has no row; any open account there will do, since no money lands in it.
 */
export function withSplitAccounts<T extends Transaction>(
  transaction: T,
  rows: readonly Transaction[],
  accounts: readonly LedgerAccount[],
): T {
  if (transaction.ledgerCategory !== 'Income') return transaction
  const splitAccountIds = { ...transaction.splitAccountIds }
  for (const bucket of BUCKETS) {
    if (splitAccountIds[bucket]) continue
    const accountId = rows.find(row => row.id === `${transaction.id}-split-${bucket}`)?.accountId
      ?? accounts.find(account => account.bucket === bucket && !account.isArchived)?.id
    if (accountId) splitAccountIds[bucket] = accountId
  }
  return { ...transaction, splitAccountIds }
}

/**
 * Replace the generated bucket rows belonging to one transaction.
 *
 * Rebuilding from scratch keeps the projection idempotent across replays and covers the edits
 * that change the set: a different amount, a different split, or income turned into an expense
 * (which yields no rows at all). Placement is not meaningful — every ledger surface sorts.
 */
const isIncomeCategory = (ledgerCategory: string | undefined) => {
  const normalized = (ledgerCategory ?? '').toLowerCase()
  return normalized === 'income' || normalized.startsWith('incomesplit:')
}

/**
 * Mirrors the server's `HistoricalIncomeSplitRows` rule: editing a salary from an earlier cycle
 * without changing its amount, date or reimbursement keeps the rows it generated, refreshing only
 * their description and accounts. Re-splitting it by today's plan showed new amounts that
 * reverted after sync.
 */
export function preserveHistoricalIncomeSplitRows<T extends { id: string | number }>(
  list: T[],
  before: Partial<Transaction> | undefined,
  parentId: string,
  isEarlierCycle: (date: string) => boolean,
  rowState: Partial<Transaction>,
  splitAccountIds?: Record<string, string>,
): T[] | null {
  const after = list.find(item => String(item.id) === parentId) as (T & Partial<Transaction>) | undefined
  if (!before || !after) return null
  const dateOf = (value: unknown) => typeof value === 'string' ? value.slice(0, 10) : ''
  if (!isIncomeCategory(before.ledgerCategory) || !isIncomeCategory(after.ledgerCategory)) return null
  if (before.amount !== after.amount || !(Number(after.amount) > 0)) return null
  if (dateOf(before.date) !== dateOf(after.date) || !isEarlierCycle(dateOf(before.date))) return null
  if ((before.stabilityRecoveryTopUpAmount ?? 0) !== (after.stabilityRecoveryTopUpAmount ?? 0)) return null

  const prefix = `${parentId}-split-`
  const children = list.filter(item => String(item.id).startsWith(prefix)) as Array<T & Partial<Transaction>>
  if (children.length === 0 || children.some(child =>
    !(child.ledgerCategory ?? '').toLowerCase().startsWith('transfer:income->') || Number(child.amount) < 0)) return null
  const total = children.reduce((sum, child) => sum + Number(child.amount), 0)
  if (Math.abs(total - Number(after.amount)) > 0.005) return null

  return list.map(item => {
    if (!String(item.id).startsWith(prefix)) return item
    const bucket = String(item.id).slice(prefix.length)
    return {
      ...item,
      date: after.date,
      postedAt: after.postedAt,
      description: `[Split: ${bucket}] ${after.description ?? ''}`,
      ...(splitAccountIds?.[bucket] ? { accountId: splitAccountIds[bucket].trim() } : {}),
      ...rowState,
    }
  })
}

/** The bucket rows of a moved salary on their new date, or null when none of them is loaded. */
export function moveIncomeSplitRows<T extends { id: string | number }>(
  list: T[],
  parentId: string,
  date: string,
  rowState: Partial<Transaction>,
): T[] | null {
  const prefix = `${parentId}-split-`
  if (!list.some(item => String(item.id).startsWith(prefix))) return null
  return list.map(item => String(item.id).startsWith(prefix) ? { ...item, date, ...rowState } : item)
}

export function projectIncomeSplitRows<T extends { id: string | number }>(
  list: T[],
  parentId: string,
  allocations: IncomeAllocations | undefined,
  rowState: Partial<Transaction>,
): T[] {
  const previousAccountIdByBucket: Record<string, string | undefined> = {}
  const rest: T[] = []
  for (const item of list) {
    const id = String(item.id)
    if (!id.startsWith(`${parentId}-split-`)) {
      rest.push(item)
      continue
    }
    const bucket = id.slice(`${parentId}-split-`.length)
    const existing = (item as T & Partial<Transaction>).accountId
    if (existing) previousAccountIdByBucket[bucket] = existing
  }
  const parent = rest.find(item => String(item.id) === parentId) as (T & Transaction) | undefined
  if (!parent) return rest

  const rows = buildIncomeSplitRows(parent, allocations, previousAccountIdByBucket)
  return rows.length === 0 ? rest : [...rest, ...rows.map(row => ({ ...row, ...rowState }) as unknown as T)]
}
