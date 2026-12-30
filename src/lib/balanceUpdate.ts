import type { LedgerAccount, LedgerAccountKind } from '../types'
import { isCreditCardKind } from './creditCards'
import { typedAmount } from './math'
import { roundMoney } from './money'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from './moneyLimits'

/** Balances closer than half a cent are the same balance. */
export const BALANCE_EPSILON = 0.005

/** What a bucket's commitments and unpaid bills hold, from `getCommittedBreakdown`. */
export interface BucketHold {
  goals: number
  bills: number
  committed: number
}

export interface BalanceUpdateLine {
  account: LedgerAccount
  current: number
  /** The recorded balance until the field holds a readable, allowed amount. */
  target: number
  diff: number
  changed: boolean
  /** A calculation still being typed. Not an error yet, but not a balance to save either. */
  isIncomplete: boolean
  error?: string
}

export interface BucketUpdatePlan {
  bucket: LedgerAccount['bucket']
  /** The bucket's open accounts; closed ones count in the totals but cannot be changed. */
  lines: BalanceUpdateLine[]
  before: number
  after: number
  diff: number
  hold?: BucketHold
  error?: string
  changedCount: number
}

// A card is typed as what is owed, a positive number, while its balance sits below zero by that
// amount. The sign flips only here, where the field is read and written.
const balanceSign = (kind: LedgerAccountKind) => isCreditCardKind(kind) ? -1 : 1

export const balanceInputValue = (balance: number, kind: LedgerAccountKind): string =>
  (roundMoney(balance * balanceSign(kind)) + 0).toFixed(2)

/** The balance a field stands for: null when blank, NaN while it cannot be read. */
export const readBalanceInput = (value: string, kind: LedgerAccountKind): number | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = typedAmount(trimmed)
  return Number.isFinite(parsed) ? roundMoney(parsed * balanceSign(kind)) + 0 : Number.NaN
}

const isSameBalance = (left: number, right: number) => Math.abs(roundMoney(left) - roundMoney(right)) < BALANCE_EPSILON

/** Only a card may be set below zero, though an account activity has overdrawn may stay as it is. */
function targetError(target: number, account: LedgerAccount): string | undefined {
  if (Math.abs(target) > MAX_MONEY_AMOUNT) return `A balance cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
  if (target < 0 && !isCreditCardKind(account.kind) && !isSameBalance(target, account.remaining)) return 'This account cannot go below zero.'
  return undefined
}

/** What a hold is for, in the words the Accounts page uses for it. */
export const heldFor = ({ goals, bills }: BucketHold): string =>
  goals > 0 && bills > 0 ? 'bills and goals' : goals > 0 ? 'goals' : 'bills'

/** A bucket's total once what goals and bills need is set aside: what is left free, or how far short it is. */
export function splitHeldTotal(total: number, hold: BucketHold): { free: number; short: number } {
  return {
    free: roundMoney(Math.max(0, total - hold.committed)),
    short: roundMoney(Math.max(0, hold.committed - total)),
  }
}

/**
 * Why a correction would be refused: it takes money out and leaves less than goals and bills need.
 * One that keeps or raises the total is allowed even while the bucket is already short, so a
 * shortfall can be put right a step at a time. The server decides the same way.
 */
export function bucketFloorError({ bucket, before, after, hold, money }: {
  bucket: string
  before: number
  after: number
  hold: BucketHold | undefined
  money: (value: number) => string
}): string | undefined {
  if (!hold || hold.committed <= 0) return undefined
  const { short } = splitHeldTotal(after, hold)
  if (roundMoney(before - after) < BALANCE_EPSILON || short < BALANCE_EPSILON) return undefined
  return `${bucket} needs ${money(hold.committed)} for its ${heldFor(hold)}, and this leaves it ${money(short)} short. ${hold.goals > 0 ? 'Take money off a goal first, or check the amount.' : 'Check the amount.'}`
}

/**
 * Turns "this is what my bank shows" into the change to each account and its bucket. A field left
 * blank keeps the recorded balance: not knowing a balance is never the same as it being zero.
 */
export function planBucketUpdate({ bucket, accounts, inputs, hold, money }: {
  bucket: LedgerAccount['bucket']
  /** Every account in the bucket, closed ones included: the total counts them all. */
  accounts: readonly LedgerAccount[]
  inputs: Readonly<Record<string, string | undefined>>
  hold?: BucketHold
  money: (value: number) => string
}): BucketUpdatePlan {
  const lines = accounts.filter(account => !account.isArchived && !account.isPendingDelete).map((account): BalanceUpdateLine => {
    const current = roundMoney(account.remaining)
    const read = inputs[account.id] === undefined ? null : readBalanceInput(inputs[account.id]!, account.kind)
    const isIncomplete = read !== null && Number.isNaN(read)
    const error = read === null || isIncomplete ? undefined : targetError(read, account)
    const target = read === null || isIncomplete || error ? current : read
    const diff = roundMoney(target - current)
    return { account, current, target, diff, changed: Math.abs(diff) >= BALANCE_EPSILON, isIncomplete, error }
  })
  const before = roundMoney(accounts.reduce((sum, account) => sum + roundMoney(account.remaining), 0))
  const diff = roundMoney(lines.reduce((sum, line) => sum + line.diff, 0))
  const after = roundMoney(before + diff)
  return {
    bucket,
    lines,
    before,
    after,
    diff,
    hold,
    error: bucketFloorError({ bucket, before, after, hold, money }),
    changedCount: lines.filter(line => line.changed).length,
  }
}
