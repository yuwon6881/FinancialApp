import type { LedgerAccount, LedgerAccountKind } from '../../types'
import type { WireLedgerAccount } from '../apiTypes'
import { deobfuscateAmount, deobfuscateLedgerAccount, obfuscateAmount } from './amounts'
import { invalidateCache, jsonBody, request } from './client'

export interface LedgerAccountMutation {
  id?: string
  name: string
  bucket: LedgerAccount['bucket']
  kind: LedgerAccountKind
  isArchived?: boolean
  openingAmount?: number
  /** Omitted keeps the stored limit; null clears it. */
  creditLimit?: number | null
  /** Omitted keeps the stored statement day; null clears it. */
  statementDay?: number | null
}

export interface LedgerAccountReconcileTarget {
  id?: string | null
  name: string
  bucket?: LedgerAccount['bucket']
  kind?: LedgerAccountKind
  isArchived: boolean
  expectedCurrent: number
  target: number
  expectedName?: string
  expectedKind?: LedgerAccountKind
  expectedIsArchived?: boolean
  /** Omitted keeps the stored limit; null clears it. */
  creditLimit?: number | null
}

// Absent and null mean different things to the server, so an unset limit stays off the wire.
const creditLimitField = (creditLimit: number | null | undefined) =>
  creditLimit === undefined
    ? {}
    : { creditLimit: creditLimit === null ? null : obfuscateAmount(creditLimit) }

export interface LedgerAccountReconcileInput {
  operationId: string
  bucket: LedgerAccount['bucket']
  expectedBucketTotal: number
  expectedCommitted?: number
  description?: string
  /** Accepted for compatibility with queued pre-change operations; new callers omit it. */
  adjustmentAccountId?: string | null
  targets: LedgerAccountReconcileTarget[]
}

export interface LedgerAccountReconcileTransaction {
  id: string
  date: string
  description: string
  category: string
  ledgerCategory: string
  amount: number
  accountId?: string | null
  counterAccountId?: string | null
  isAccountBalanceAdjustment?: boolean
  stabilityRepaymentCycles?: number | null
  stabilityReloadIntent?: string | null
}

export interface LedgerAccountReconcileResult {
  accounts: LedgerAccount[]
  transactions: LedgerAccountReconcileTransaction[]
}

function toBody(account: LedgerAccountMutation) {
  return {
    id: account.id,
    name: account.name,
    bucket: account.bucket,
    kind: account.kind,
    isArchived: account.isArchived ?? false,
    openingAmount: obfuscateAmount(account.openingAmount ?? 0),
    ...creditLimitField(account.creditLimit),
    ...(account.statementDay === undefined ? {} : { statementDay: account.statementDay }),
  }
}

export async function fetchLedgerAccounts(signal?: AbortSignal): Promise<LedgerAccount[]> {
  const data = await request<WireLedgerAccount[]>('/accounts', {
    signal,
    errorMessage: 'Could not load ledger accounts',
  })
  return (data || []).map(deobfuscateLedgerAccount)
}

export async function addLedgerAccount(account: LedgerAccountMutation): Promise<LedgerAccount> {
  const data = await request<WireLedgerAccount>('/accounts', {
    method: 'POST',
    ...jsonBody(toBody(account)),
    errorMessage: 'Could not add ledger account',
  })
  invalidateCache()
  return deobfuscateLedgerAccount(data)
}

/**
 * `seen` is the account as it was when this edit was made. With it the server keeps what another
 * device changed in the meantime and this edit left alone.
 */
export async function updateLedgerAccount(id: string, account: LedgerAccountMutation, seen?: LedgerAccount): Promise<LedgerAccount> {
  const data = await request<WireLedgerAccount>(`/accounts/${encodeURIComponent(id)}`, {
    method: 'PUT',
    ...jsonBody({
      ...toBody({ ...account, id }),
      // An unset limit or day is null in the copy, so clearing one elsewhere is told apart from it.
      ...(seen ? { seen: toBody({ ...seen, creditLimit: seen.creditLimit ?? null, statementDay: seen.statementDay ?? null }) } : {}),
    }),
    errorMessage: 'Could not update ledger account',
  })
  invalidateCache()
  return deobfuscateLedgerAccount(data)
}

/** Answers with the account as the server held it, or nothing when it was already gone. */
export async function deleteLedgerAccount(id: string): Promise<LedgerAccount | undefined> {
  const deleted = await request<WireLedgerAccount | undefined>(`/accounts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    errorMessage: 'Could not delete ledger account',
  })
  invalidateCache()
  return deleted ? deobfuscateLedgerAccount(deleted) : undefined
}

export async function reconcileLedgerAccounts(input: LedgerAccountReconcileInput): Promise<LedgerAccountReconcileResult> {
  const data = await request<{
    accounts: WireLedgerAccount[]
    transactions?: Array<Omit<LedgerAccountReconcileTransaction, 'amount'> & { amount: string | number }>
  }>('/accounts/reconcile', {
    method: 'POST',
    ...jsonBody({
      operationId: input.operationId,
      bucket: input.bucket,
      expectedBucketTotal: obfuscateAmount(input.expectedBucketTotal),
      expectedCommitted: input.expectedCommitted === undefined
        ? undefined : obfuscateAmount(input.expectedCommitted),
      description: input.description,
      adjustmentAccountId: input.adjustmentAccountId ?? null,
      targets: input.targets.map(target => ({
        id: target.id,
        name: target.name,
        kind: target.kind,
        isArchived: target.isArchived,
        expectedCurrent: obfuscateAmount(target.expectedCurrent),
        target: obfuscateAmount(target.target),
        expectedName: target.expectedName,
        expectedKind: target.expectedKind,
        expectedIsArchived: target.expectedIsArchived,
        ...creditLimitField(target.creditLimit),
      })),
    }),
    errorMessage: 'Could not reconcile ledger accounts',
  })
  invalidateCache()
  return {
    accounts: (data.accounts || []).map(deobfuscateLedgerAccount),
    transactions: (data.transactions || []).map(transaction => ({
      ...transaction,
      amount: deobfuscateAmount(transaction.amount),
    })),
  }
}
