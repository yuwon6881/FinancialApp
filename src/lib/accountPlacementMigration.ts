import type { LedgerAccount, RecurringPayment } from '../types'
import type { OutboxPayload, QueuedOp } from './outbox'

const BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
type Bucket = typeof BUCKETS[number]

export interface AccountPlacementMigrationResult {
  pendingOps: QueuedOp[]
  failedOps: QueuedOp[]
  changed: boolean
  reviewCount: number
}

export type AccountPlacementSelections = Record<string, string>

function bucket(value: unknown): Bucket | null {
  if (typeof value !== 'string') return null
  const match = BUCKETS.find(item => item.toLowerCase() === value.trim().toLowerCase())
  return match ?? null
}

interface AccountAvailability {
  confirmed: Map<Bucket, LedgerAccount[]>
  pendingAdds: Map<string, { bucket: Bucket; index: number }>
}

function buildAccountAvailability(accounts: LedgerAccount[], pendingOps: readonly QueuedOp[]): AccountAvailability {
  const pendingAddIndex = new Map<string, number>()
  const existingModifiedIds = new Set<string>()
  pendingOps.forEach((op, index) => {
    if (op.entity === 'ledgerAccount' && op.type === 'add') {
      if (!pendingAddIndex.has(op.targetId)) pendingAddIndex.set(op.targetId, index)
      return
    }
    if (op.entity === 'ledgerAccount' && op.type === 'update') {
      existingModifiedIds.add(op.targetId)
      return
    }
    if (op.entity === 'ledgerAccountReconcile' && op.type === 'add') {
      const reconciliation = op.payload?.reconciliation as { targets?: unknown } | undefined
      if (!Array.isArray(reconciliation?.targets)) return
      for (const rawTarget of reconciliation.targets) {
        if (!rawTarget || typeof rawTarget !== 'object') continue
        const targetId = (rawTarget as { id?: unknown }).id
        if (typeof targetId === 'string' && targetId.trim()) existingModifiedIds.add(targetId.trim())
      }
    }
  })

  const confirmed = new Map<Bucket, LedgerAccount[]>()
  const pendingAdds = new Map<string, { bucket: Bucket; index: number }>()
  for (const name of BUCKETS) {
    confirmed.set(name, accounts.filter(account =>
      account.bucket === name
      && !account.isArchived
      && !account.isPendingDelete
      && (!account.isPendingSync || (existingModifiedIds.has(account.id) && !pendingAddIndex.has(account.id)))))
  }
  for (const account of accounts) {
    const addedAt = pendingAddIndex.get(account.id)
    const accountBucket = bucket(account.bucket)
    if (addedAt !== undefined && accountBucket && !account.isArchived && !account.isPendingDelete) {
      pendingAdds.set(account.id, { bucket: accountBucket, index: addedAt })
    }
  }
  return { confirmed, pendingAdds }
}

function chooseSoleAccount(accounts: AccountAvailability, name: Bucket | null): string | null {
  if (!name) return null
  const rows = accounts.confirmed.get(name)
  return rows?.length === 1 ? rows[0].id : null
}

function sameLiveAccount(
  accounts: AccountAvailability,
  id: unknown,
  expectedBucket: Bucket | null,
  opIndex?: number,
): boolean {
  if (typeof id !== 'string' || !id.trim()) return false
  if (Array.from(accounts.confirmed.values()).some(rows =>
    rows.some(account => account.id === id && (!expectedBucket || account.bucket === expectedBucket)))) {
    return true
  }
  // An account created earlier in the same outbox will already exist on the server when this op drains.
  if (opIndex !== undefined) {
    const added = accounts.pendingAdds.get(id)
    if (added && added.index < opIndex && (!expectedBucket || added.bucket === expectedBucket)) return true
  }
  return false
}

/** A bill's payment and the Ledger row that stands for it until it is sent, in one account. */
function paidFrom(payload: OutboxPayload, accountId: string): OutboxPayload {
  const row = payload.optimisticTransaction
  return { ...payload, accountId, ...(row && typeof row === 'object' ? { optimisticTransaction: { ...row, accountId } } : {}) }
}

function markNeedsReview(op: QueuedOp, buckets: string[]): QueuedOp {
  return {
    ...op,
    needsAccountReview: true,
    needsAccountReviewBuckets: Array.from(new Set(buckets.filter(Boolean))),
    lastError: 'Needs account: choose a live account' + (buckets.length ? ' for ' + buckets.join(', ') + '.' : '.'),
  }
}

/** Apply the account choices made in the shared failed-operation review sheet. */
export function resolveAccountPlacementOperation(
  op: QueuedOp,
  selections: AccountPlacementSelections,
): QueuedOp {
  const payload = { ...(op.payload ?? {}) }
  const category = typeof payload.ledgerCategory === 'string' ? payload.ledgerCategory.trim() : ''
  const categoryKey = category.toLowerCase()
  const selected = (name: string) => selections[name] || undefined

  if (categoryKey === 'income' || categoryKey.startsWith('incomesplit:')) {
    const splitAccountIds = payload.splitAccountIds && typeof payload.splitAccountIds === 'object'
      ? { ...payload.splitAccountIds }
      : {}
    for (const name of BUCKETS) {
      const accountId = selected(name)
      if (accountId) splitAccountIds[name] = accountId
    }
    payload.splitAccountIds = splitAccountIds
  } else if (categoryKey === 'accountmove') {
    payload.accountId = selected('source') ?? payload.accountId
    payload.counterAccountId = selected('destination') ?? payload.counterAccountId
  } else {
    const transfer = /^transfer:([^>]+)->([^>]+)$/i.exec(category)
    if (transfer && transfer[1].trim().toLowerCase() === 'income') {
      const destination = bucket(transfer[2])
      payload.accountId = destination ? (selected(destination) ?? payload.accountId) : payload.accountId
    } else if (transfer) {
      const source = bucket(transfer[1])
      const destination = bucket(transfer[2])
      payload.accountId = source ? (selected(source) ?? payload.accountId) : payload.accountId
      payload.counterAccountId = destination ? (selected(destination) ?? payload.counterAccountId) : payload.counterAccountId
    } else {
      const directBucket = bucket(category)
      if (directBucket) payload.accountId = selected(directBucket) ?? payload.accountId
    }
  }

  if (op.entity === 'recurringPayment' && (op.type === 'add' || op.type === 'update')) {
    const ledgerBucket = bucket(payload.ledgerCategory)
    if (ledgerBucket) payload.accountId = selected(ledgerBucket) ?? payload.accountId
  } else if (op.entity === 'recurringOccurrence' || (op.entity === 'recurringPayment' && op.type === 'payEarly')) {
    const accountId = Object.values(selections).find(Boolean)
    if (accountId) Object.assign(payload, paidFrom(payload, accountId))
  } else if (op.entity === 'wishlistItem' && op.type === 'purchase') {
    payload.accountId = selected('Rewards') ?? payload.accountId
  } else if (op.entity === 'ledgerAccountReconcile' && op.type === 'add') {
    const reconciliation = payload.reconciliation
    if (reconciliation && typeof reconciliation === 'object') {
      const value = reconciliation as Record<string, unknown>
      const ledgerBucket = bucket(value.bucket)
      payload.reconciliation = {
        ...value,
        adjustmentAccountId: ledgerBucket ? (selected(ledgerBucket) ?? value.adjustmentAccountId) : value.adjustmentAccountId,
      }
    }
  }

  return {
    ...op,
    payload,
    retryCount: 0,
    needsAccountReview: false,
    needsAccountReviewBuckets: undefined,
    lastError: undefined,
  }
}

function resolvePayload(
  op: QueuedOp,
  accounts: AccountAvailability,
  recurringById: Map<string, RecurringPayment>,
  opIndex?: number,
): { payload?: OutboxPayload; reviewBuckets: string[]; relevant: boolean } {
  const payload = op.payload ? { ...op.payload } : undefined
  if (!payload) return { payload, reviewBuckets: [], relevant: false }

  if (op.entity === 'transaction' && (op.type === 'add' || op.type === 'update')) {
    const category = typeof payload.ledgerCategory === 'string' ? payload.ledgerCategory.trim() : ''
    const directBucket = bucket(category)
    if (directBucket) {
      if (sameLiveAccount(accounts, payload.accountId, directBucket, opIndex)) return { payload, reviewBuckets: [], relevant: true }
      const selected = chooseSoleAccount(accounts, directBucket)
      if (selected) return { payload: { ...payload, accountId: selected }, reviewBuckets: [], relevant: true }
      return { payload, reviewBuckets: [directBucket], relevant: true }
    }

    if (category.toLowerCase() === 'income' || category.toLowerCase().startsWith('incomesplit:')) {
      const current = payload.splitAccountIds && typeof payload.splitAccountIds === 'object'
        ? { ...payload.splitAccountIds }
        : {}
      const reviewBuckets: string[] = []
      for (const name of BUCKETS) {
        if (sameLiveAccount(accounts, current[name], name, opIndex)) continue
        const selected = chooseSoleAccount(accounts, name)
        if (selected) current[name] = selected
        else reviewBuckets.push(name)
      }
      return { payload: { ...payload, splitAccountIds: current }, reviewBuckets, relevant: true }
    }

    if (category.toLowerCase() === 'accountmove') {
      const validSource = sameLiveAccount(accounts, payload.accountId, null, opIndex)
      const validDestination = sameLiveAccount(accounts, payload.counterAccountId, null, opIndex)
      if (validSource && validDestination) return { payload, reviewBuckets: [], relevant: true }
      return { payload, reviewBuckets: ['the source and destination accounts'], relevant: true }
    }

    const transfer = /^transfer:([^>]+)->([^>]+)$/i.exec(category)
    if (transfer) {
      const sourceIsIncome = transfer[1].trim().toLowerCase() === 'income'
      const sourceBucket = bucket(transfer[1])
      const destinationBucket = bucket(transfer[2])
      const reviewBuckets: string[] = []
      let next = { ...payload }
      if (sourceIsIncome && destinationBucket) {
        if (!sameLiveAccount(accounts, next.accountId, destinationBucket, opIndex)) {
          const selected = chooseSoleAccount(accounts, destinationBucket)
          if (selected) next = { ...next, accountId: selected }
          else reviewBuckets.push(destinationBucket)
        }
        return { payload: next, reviewBuckets, relevant: true }
      }
      if (sourceBucket && !sameLiveAccount(accounts, next.accountId, sourceBucket, opIndex)) {
        const selected = chooseSoleAccount(accounts, sourceBucket)
        if (selected) next = { ...next, accountId: selected }
        else reviewBuckets.push(sourceBucket)
      }
      if (destinationBucket && !sameLiveAccount(accounts, next.counterAccountId, destinationBucket, opIndex)) {
        const selected = chooseSoleAccount(accounts, destinationBucket)
        if (selected) next = { ...next, counterAccountId: selected }
        else reviewBuckets.push(destinationBucket)
      }
      return { payload: next, reviewBuckets, relevant: true }
    }
  }

  if (op.entity === 'recurringPayment' && (op.type === 'add' || op.type === 'update')) {
    const ledgerBucket = bucket(payload.ledgerCategory)
    if (!ledgerBucket) return { payload, reviewBuckets: [], relevant: false }
    if (sameLiveAccount(accounts, payload.accountId, ledgerBucket, opIndex)) return { payload, reviewBuckets: [], relevant: true }
    const selected = chooseSoleAccount(accounts, ledgerBucket)
    return selected
      ? { payload: { ...payload, accountId: selected }, reviewBuckets: [], relevant: true }
      : { payload, reviewBuckets: [ledgerBucket], relevant: true }
  }

  if (op.entity === 'recurringOccurrence' && op.type === 'settle') {
    // Skipping a bill moves no money, so there is no account to ask for.
    if (payload.status === 'Discarded') return { payload, reviewBuckets: [], relevant: false }
    const recurringId = typeof payload.recurringPaymentId === 'string' ? payload.recurringPaymentId : ''
    const payment = recurringById.get(recurringId)
    // A due bill keeps the bucket it came due in, which the bill may have left since.
    const row = payload.optimisticTransaction
    const dueBucket = row && typeof row === 'object' && 'ledgerCategory' in row ? bucket(row.ledgerCategory) : null
    const ledgerBucket = dueBucket ?? bucket(payment?.ledgerCategory)
    if (!ledgerBucket) return { payload, reviewBuckets: ['the recurring payment account'], relevant: true }
    if (sameLiveAccount(accounts, payload.accountId, ledgerBucket, opIndex)) return { payload, reviewBuckets: [], relevant: true }
    if (payment && sameLiveAccount(accounts, payment.accountId, ledgerBucket, opIndex)) {
      return { payload: paidFrom(payload, payment.accountId), reviewBuckets: [], relevant: true }
    }
    const selected = chooseSoleAccount(accounts, ledgerBucket)
    return selected
      ? { payload: paidFrom(payload, selected), reviewBuckets: [], relevant: true }
      : { payload, reviewBuckets: [ledgerBucket], relevant: true }
  }

  if (op.entity === 'recurringPayment' && op.type === 'payEarly') {
    const payment = recurringById.get(String(op.targetId))
    const ledgerBucket = bucket(payment?.ledgerCategory)
    if (!ledgerBucket) return { payload, reviewBuckets: ['the recurring payment account'], relevant: true }
    if (sameLiveAccount(accounts, payload.accountId, ledgerBucket, opIndex)) return { payload, reviewBuckets: [], relevant: true }
    if (payment && sameLiveAccount(accounts, payment.accountId, ledgerBucket, opIndex)) {
      return { payload: { ...payload, accountId: payment.accountId }, reviewBuckets: [], relevant: true }
    }
    const selected = chooseSoleAccount(accounts, ledgerBucket)
    return selected
      ? { payload: { ...payload, accountId: selected }, reviewBuckets: [], relevant: true }
      : { payload, reviewBuckets: [ledgerBucket], relevant: true }
  }

  if (op.entity === 'wishlistItem' && op.type === 'purchase') {
    if (sameLiveAccount(accounts, payload.accountId, 'Rewards', opIndex)) return { payload, reviewBuckets: [], relevant: true }
    const selected = chooseSoleAccount(accounts, 'Rewards')
    return selected
      ? { payload: { ...payload, accountId: selected }, reviewBuckets: [], relevant: true }
      : { payload, reviewBuckets: ['Rewards'], relevant: true }
  }

  if (op.entity === 'ledgerAccountReconcile' && op.type === 'add') {
    const reconciliation = payload.reconciliation
    if (!reconciliation || typeof reconciliation !== 'object') return { payload, reviewBuckets: [], relevant: false }
    const value = reconciliation as { bucket?: unknown; targets?: unknown; expectedBucketTotal?: unknown; adjustmentAccountId?: unknown }
    const ledgerBucket = bucket(value.bucket)
    const targets = Array.isArray(value.targets) ? value.targets : []
    const expectedBucketTotal = typeof value.expectedBucketTotal === 'number' ? value.expectedBucketTotal : null
    const targetTotal = targets.reduce((sum, target) => {
      if (!target || typeof target !== 'object') return sum
      const row = target as { target?: unknown }
      return sum + (typeof row.target === 'number' ? row.target : 0)
    }, 0)
    const needsCorrection = ledgerBucket !== null && (expectedBucketTotal !== null
      ? Math.abs(targetTotal - expectedBucketTotal) >= 0.005
      : targets.some(target => {
        if (!target || typeof target !== 'object') return false
        const row = target as { expectedCurrent?: unknown; target?: unknown }
        return typeof row.expectedCurrent === 'number' && typeof row.target === 'number' && Math.abs(row.expectedCurrent - row.target) >= 0.005
      }))
    if (!needsCorrection || !ledgerBucket) return { payload, reviewBuckets: [], relevant: false }
    if (sameLiveAccount(accounts, value.adjustmentAccountId, ledgerBucket, opIndex)) return { payload, reviewBuckets: [], relevant: true }
    const selected = chooseSoleAccount(accounts, ledgerBucket)
    return selected
      ? { payload: { ...payload, reconciliation: { ...value, adjustmentAccountId: selected } }, reviewBuckets: [], relevant: true }
      : { payload, reviewBuckets: [ledgerBucket], relevant: true }
  }

  return { payload, reviewBuckets: [], relevant: false }
}

function migrateOne(
  op: QueuedOp,
  accounts: AccountAvailability,
  recurringById: Map<string, RecurringPayment>,
  opIndex?: number,
): { op: QueuedOp; review: boolean; resolved: boolean } {
  const resolved = resolvePayload(op, accounts, recurringById, opIndex)
  if (!resolved.relevant) return { op, review: false, resolved: false }
  if (resolved.reviewBuckets.length > 0) return { op: markNeedsReview(op, resolved.reviewBuckets), review: true, resolved: false }
  return {
    op: {
      ...op,
      payload: resolved.payload,
      needsAccountReview: false,
      needsAccountReviewBuckets: undefined,
      lastError: op.needsAccountReview ? undefined : op.lastError,
    },
    review: false,
    resolved: true,
  }
}

export function migrateAccountPlacementOperations(
  pendingOps: QueuedOp[],
  failedOps: QueuedOp[],
  accounts: LedgerAccount[],
  recurringPayments: RecurringPayment[] = [],
): AccountPlacementMigrationResult {
  const accountAvailability = buildAccountAvailability(accounts, pendingOps)
  const recurringById = new Map(recurringPayments.map(payment => [String(payment.id), payment]))
  const nextPending: QueuedOp[] = []
  const nextFailed = [...failedOps]
  let changed = false
  let reviewCount = 0

  pendingOps.forEach((op, opIndex) => {
    const migrated = migrateOne(op, accountAvailability, recurringById, opIndex)
    if (!migrated.review && migrated.resolved) {
      nextPending.push(migrated.op)
      changed ||= JSON.stringify(migrated.op) !== JSON.stringify(op)
      return
    }
    if (migrated.review) {
      nextFailed.push(migrated.op)
      changed = true
      reviewCount += 1
      return
    }
    nextPending.push(op)
  })

  for (let index = nextFailed.length - 1; index >= 0; index -= 1) {
    const op = nextFailed[index]
    // Only ops this migration itself blocked may go back to the queue. Every other failed op is
    // there because the *server* refused it, and a refusal is not fixed by re-checking placement:
    // requeueing one dispatched it again, it failed again, and the round trip flipped the accounts'
    // isPendingSync -- which this effect's own signature reads -- so the pair spun indefinitely.
    if (!op.needsAccountReview) continue
    const migrated = migrateOne(op, accountAvailability, recurringById)
    if (migrated.resolved) {
      nextFailed.splice(index, 1)
      nextPending.push(migrated.op)
      changed = true
    } else if (migrated.review) {
      nextFailed[index] = migrated.op
      if (JSON.stringify(migrated.op) !== JSON.stringify(op)) changed = true
      reviewCount += 1
    }
  }

  return { pendingOps: nextPending, failedOps: nextFailed, changed, reviewCount }
}
