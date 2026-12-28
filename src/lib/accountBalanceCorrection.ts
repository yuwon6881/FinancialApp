import type { LedgerAccount, LedgerAccountKind } from '../types'
import type { LedgerAccountReconcileInput, LedgerAccountReconcileTarget } from './api/accounts'
import { BALANCE_EPSILON } from './balanceUpdate'
import { roundMoney } from './money'
import { sanitizeReconciliationOperationId } from './reconciliationOperationId'

/** What a correction changes on one account. Anything left out stays as it is recorded. */
export interface AccountCorrection {
  target?: number
  name?: string
  kind?: LedgerAccountKind
  isArchived?: boolean
  /** Omitted keeps the stored limit; null clears it. */
  creditLimit?: number | null
}

/** An account created by the same correction, holding its starting balance. */
export interface NewAccountCorrection {
  id: string
  name: string
  kind: LedgerAccountKind
  target: number
  creditLimit?: number | null
}

/**
 * One bucket's balances as a single correction. The server checks the expected bucket total against
 * the live sum, so every account goes along with the balance it has now; only the ones named in
 * `corrections` get a new target, and the server records each change on the account it belongs to.
 */
export function buildBucketCorrection({ bucket, accounts, corrections = {}, added, expectedCommitted, operationId }: {
  bucket: LedgerAccount['bucket']
  accounts: ReadonlyArray<LedgerAccount>
  corrections?: Readonly<Record<string, AccountCorrection>>
  added?: NewAccountCorrection
  /** What goals and bills held when the change was made; the server refuses if it has moved since. */
  expectedCommitted?: number
  operationId?: string
}): LedgerAccountReconcileInput {
  // An account queued for deletion must not go along: the server would create it again.
  const targets: LedgerAccountReconcileTarget[] = accounts.filter(account => !account.isPendingDelete).map(account => {
    const change = corrections[account.id] ?? {}
    return {
      id: account.id,
      name: change.name?.trim() || account.name,
      bucket: account.bucket,
      kind: change.kind ?? account.kind,
      isArchived: change.isArchived ?? account.isArchived,
      expectedName: account.name,
      expectedKind: account.kind,
      expectedIsArchived: account.isArchived,
      expectedCurrent: roundMoney(account.remaining),
      target: roundMoney(change.target ?? account.remaining),
      ...(change.creditLimit !== undefined ? { creditLimit: change.creditLimit } : {}),
    }
  })
  if (added) {
    targets.push({
      id: added.id,
      name: added.name.trim(),
      bucket,
      kind: added.kind,
      isArchived: false,
      expectedCurrent: 0,
      target: roundMoney(added.target),
      ...(added.creditLimit !== undefined ? { creditLimit: added.creditLimit } : {}),
    })
  }
  return {
    operationId: sanitizeReconciliationOperationId(operationId ?? `balances-${bucket.toLowerCase()}-${Date.now()}`),
    bucket,
    expectedBucketTotal: roundMoney(targets.reduce((sum, target) => sum + target.expectedCurrent, 0)),
    ...(expectedCommitted !== undefined ? { expectedCommitted } : {}),
    targets,
  }
}

export interface SingleAccountCorrectionInput {
  account: LedgerAccount
  bucketAccounts: ReadonlyArray<LedgerAccount>
  nextBalance: number
  nextName?: string
  nextKind?: LedgerAccountKind
  /** Omitted keeps the stored limit; null clears it. */
  nextCreditLimit?: number | null
  isArchived?: boolean
  expectedCommitted?: number
  operationId?: string
}

/** Corrects one account inside its bucket, or returns null when the balance asked for is unchanged. */
export function buildSingleAccountCorrection(input: SingleAccountCorrectionInput): LedgerAccountReconcileInput | null {
  const { account } = input
  if (Math.abs(roundMoney(input.nextBalance) - roundMoney(account.remaining)) < BALANCE_EPSILON) return null
  const cleanId = account.id.replace(/[^A-Za-z0-9_-]/g, '_')
  return buildBucketCorrection({
    bucket: account.bucket,
    accounts: input.bucketAccounts.some(candidate => candidate.id === account.id)
      ? input.bucketAccounts
      : [...input.bucketAccounts, account],
    corrections: {
      [account.id]: {
        target: input.nextBalance,
        name: input.nextName,
        kind: input.nextKind,
        isArchived: input.isArchived,
        creditLimit: input.nextCreditLimit,
      },
    },
    expectedCommitted: input.expectedCommitted,
    operationId: input.operationId ?? `balance-${cleanId}-${Date.now()}`,
  })
}
