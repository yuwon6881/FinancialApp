import type { DashboardData, Transaction } from '../types'
import { applyOpsToList, incomeAllocationsAt, projectFinancialSetting, type QueuedOp } from './outbox'
import { getCycleRangeDates, MONTH_NAMES } from './cycle'
import type { IncomeAllocations } from './incomeSplitProjection'
import { getAccountBalances } from './accountAttribution'
import { netBucketAmount } from './bucketAttribution'
import { buildCycleSummaryInsights, buildReportBreakdown } from './reportCalculations'
import { financialDate } from './financialDate'
import { roundMoney } from './money'
import { pendingBucketBills } from './freeRewards'
import { isReportableIncome, isReportableInflow, isReportableOutflow } from './transactionReportSemantics'
import { buildStabilityPlanPoints, projectStabilityRecovery } from './stabilityRecovery'
import { projectCategoryLimitProgress } from './optimisticCategoryLimits'
import { financialDayEnd, plannedTargets } from './planTargets'
import { occurrencePaidSoFar } from './recurringPayments'
import { projectSkippedBill, projectUndoneSkip, undoneSkip } from './optimisticSkippedBills'
import { settledTransactionId } from './skippedBills'

export interface OptimisticDashboardInputs {
  activeOps: QueuedOp[]
  transactions: Transaction[]
}

export function projectAlternateCycle(
  dashboard: DashboardData,
  activeOps: QueuedOp[],
  selectedTransactions: Transaction[],
  currentTransactions: Transaction[],
) {
  const { setting } = dashboard
  const cycle = getCycleRangeDates(setting.selectedYear, MONTH_NAMES.indexOf(setting.selectedMonth) + 1, setting.cycleDay)
  const start = dateKey(cycle.start)
  const end = dateKey(cycle.end)
  const rows = new Map(selectedTransactions.map(transaction => [transaction.id, transaction]))
  for (const transaction of currentTransactions) rows.set(transaction.id, transaction)
  for (const operation of activeOps) {
    if (operation.entity !== 'transaction' || rows.has(operation.targetId)) continue
    const original = operation.payload?.undoSnapshot as Transaction | undefined
    if (original?.id === operation.targetId && typeof original.date === 'string' &&
        original.date < start && typeof original.amount === 'number' && typeof original.ledgerCategory === 'string') {
      rows.set(original.id, original)
    }
  }
  const transactions = [...rows.values()]
  const dashboardData = computeOptimisticDashboard(dashboard, { activeOps, transactions })
  const projectedRows = applyOpsToList(transactions, activeOps, 'transaction', {
    incomeAllocations: setting,
    incomePlanHistory: setting.planHistory,
    cycleDay: setting.cycleDay,
  }).filter(transaction => !transaction.isPendingDelete)
  return {
    dashboardData,
    transactions: projectedRows.filter(transaction => transaction.date >= start && transaction.date <= end),
  }
}

/**
 * Moves each bucket's account balances by what the waiting changes do to them by the cycle's end,
 * from the same rows that move the bucket itself, so the two always add up. A row dated after the
 * cycle belongs to neither.
 */
function projectCycleAccounts(
  categories: DashboardData['categories'],
  baseRows: readonly Transaction[],
  projectedRows: readonly Transaction[],
  end: string,
): DashboardData['categories'] {
  const accounts = categories.flatMap(category => (category.accounts ?? []).map(({ id }) => ({ id, bucket: category.name })))
  if (accounts.length === 0) return categories
  const effectsThroughEnd = (rows: readonly Transaction[]) =>
    getAccountBalances(rows.filter(transaction => transaction.date <= end), accounts)
  const before = effectsThroughEnd(baseRows)
  const after = effectsThroughEnd(projectedRows)
  return categories.map(category => ({
    ...category,
    accounts: category.accounts?.map(account => ({
      ...account,
      remaining: roundMoney(account.remaining + (after.get(account.id) ?? 0) - (before.get(account.id) ?? 0)),
    })),
  }))
}

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/**
 * Moves what each bucket was meant to receive with the income that is waiting to be sent, and the
 * share beside it with a change of plan. Growth otherwise read "0% of plan" under the very salary
 * that had filled it, until the server answered.
 */
function applyPlannedShares(
  data: DashboardData,
  server: DashboardData,
  activeOps: QueuedOp[],
  baseIncome: readonly Transaction[],
  projectedIncome: readonly Transaction[],
  cycleEnd: string,
): void {
  const { essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc, planHistory } = server.setting
  const allocations: IncomeAllocations = { essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc }
  const planAt = (ops: QueuedOp[], postedAt: number) =>
    incomeAllocationsAt(allocations, ops, postedAt, planHistory) ?? allocations
  const closingAt = cycleEnd < financialDate() ? financialDayEnd(cycleEnd) : Date.now()
  // Income the server already has keeps its posting time and its plan: a change of plan that is
  // still waiting takes effect after it, however long ago the change was made.
  const recorded = new Map(baseIncome.map(row => [String(row.id), row.postedAt ?? row.date]))
  const before = plannedTargets(baseIncome, postedAt => planAt([], postedAt), closingAt)
  const after = plannedTargets(projectedIncome, (postedAt, row) => {
    const known = row && recorded.get(String(row.id))
    return known ? planAt([], Date.parse(known)) : planAt(activeOps, postedAt)
  }, closingAt)
  for (const category of data.categories) {
    const bucket = (Object.keys(after.targets) as (keyof typeof after.targets)[])
      .find(name => name.toLowerCase() === category.name.toLowerCase())
    if (!bucket) continue
    const moved = after.targets[bucket] - before.targets[bucket]
    if (Math.abs(moved) >= 0.005) category.target = roundMoney(category.target + moved)
    if (Math.abs(after.shares[bucket] - before.shares[bucket]) > 1e-9) category.allocation = after.shares[bucket]
  }
}

/**
 * Deleting a bill's payment, or lowering it, makes the bill owed again, as the server works out when
 * the change arrives. Without it the money came back to the bucket with nothing held for the bill.
 */
function applyChangedBillPayments(
  data: DashboardData,
  baseRows: readonly Transaction[],
  projectedRows: readonly Transaction[],
): void {
  const projectedById = new Map(projectedRows.map(row => [String(row.id), row]))
  const changes = new Map<string, number>()
  for (const row of baseRows) {
    if (!row.recurringPaymentId || !row.recurringOccurrenceDate) continue
    const after = projectedById.get(String(row.id))
    const change = Math.abs(after?.amount ?? 0) - Math.abs(row.amount)
    if (Math.abs(change) < 0.005) continue
    const key = `${row.recurringPaymentId}|${row.recurringOccurrenceDate.slice(0, 10)}`
    changes.set(key, (changes.get(key) ?? 0) + change)
  }
  if (changes.size === 0) return
  data.activeRecurringPayments = data.activeRecurringPayments.map(payment => {
    const change = changes.get(`${payment.recurringPaymentId}|${payment.dueDate.slice(0, 10)}`)
    if (change === undefined || payment.status === 'Discarded' || payment.status === 'SettledByLoanPayoff') return payment
    const scheduled = payment.scheduledAmount == null ? null : Math.abs(payment.scheduledAmount)
    const already = payment.paidAmount ?? occurrencePaidSoFar(baseRows, payment.recurringPaymentId, payment.dueDate)
    const paidAmount = Math.max(0, roundMoney(already + change))
    const status = paidAmount <= 0 ? 'Pending' : !scheduled || paidAmount >= scheduled ? 'Paid' : 'PartiallyPaid'
    const remainingAmount = scheduled === null ? undefined : Math.max(0, roundMoney(scheduled - paidAmount))
    return {
      ...payment,
      status,
      isPaid: status === 'Paid',
      paidAmount,
      remainingAmount,
      amount: status === 'PartiallyPaid' ? remainingAmount ?? null : scheduled ?? payment.amount,
      paidDate: status === 'Paid' ? payment.paidDate : null,
    }
  })
}

/** A closed cycle is measured against the target it closed with, as the server measures it. */
function stabilityReached(data: DashboardData, balance: number | undefined) {
  const target = data.stats.stabilityTargetAtCycleClose ?? data.setting.targetStabilityFund
  return balance !== undefined && target > 0 ? Math.max(0, balance / target) : 0
}

/**
 * Pausing or deleting a bill stops asking for it and frees what was held back for it, and resuming
 * holds it back again. The server says so on the next refresh; until then the bill just removed
 * stayed on the list of bills to review.
 */
function applyQueuedBillSchedules(data: DashboardData, activeOps: readonly QueuedOp[]): void {
  const asksFor = new Map<string, boolean>()
  for (const operation of [...activeOps].sort((left, right) => left.createdAt - right.createdAt)) {
    if (operation.entity !== 'recurringPayment') continue
    if (operation.type === 'delete') asksFor.set(operation.targetId, false)
    else if (operation.type === 'add') asksFor.set(operation.targetId, operation.payload?.active !== false)
    else if (typeof operation.payload?.active === 'boolean') asksFor.set(operation.targetId, operation.payload.active)
  }
  if (asksFor.size === 0) return
  data.activeRecurringPayments = data.activeRecurringPayments.map(payment => {
    const active = asksFor.get(payment.recurringPaymentId)
    return active === undefined ? payment : { ...payment, isActiveSchedule: active }
  })
  data.pendingNotifications = data.pendingNotifications.filter(notification =>
    asksFor.get(notification.recurringPaymentId) !== false)
  data.skippedBills = data.skippedBills?.filter(bill => asksFor.get(bill.recurringPaymentId) !== false)
}

export function computeOptimisticDashboard(
  dashboardData: DashboardData | null,
  { activeOps, transactions }: OptimisticDashboardInputs,
): DashboardData | null {
  if (!dashboardData) return null

  const data: DashboardData = {
    ...dashboardData,
    setting: { ...dashboardData.setting },
    stats: { ...dashboardData.stats },
    categories: (dashboardData.categories ?? []).map(category => ({ ...category })),
    activeRecurringPayments: (dashboardData.activeRecurringPayments ?? []).map(payment => ({ ...payment })),
    pendingNotifications: (dashboardData.pendingNotifications ?? []).map(notification => ({ ...notification })),
    trendPoints: (dashboardData.trendPoints ?? []).map(point => ({ ...point })),
    last3TrendPoints: (dashboardData.last3TrendPoints ?? []).map(point => ({ ...point })),
    last6TrendPoints: (dashboardData.last6TrendPoints ?? []).map(point => ({ ...point })),
    allTimeTrendPoints: (dashboardData.allTimeTrendPoints ?? []).map(point => ({ ...point })),
  }

  data.setting = projectFinancialSetting(data.setting, activeOps)
  applyQueuedBillSchedules(data, activeOps)

  const settingsOperations = activeOps.filter(operation =>
    operation.entity === 'settings' && operation.type === 'update')
  const hasSettingsProjection = settingsOperations.length > 0
  const hasRecurringScheduleProjection = activeOps.some(operation => operation.entity === 'recurringPayment')
  const hasTransactionProjection = activeOps.some(operation =>
    operation.entity === 'transaction' ||
    operation.entity === 'ledgerAccountReconcile' ||
    (operation.entity === 'ledgerAccount' && operation.type === 'add' && Math.abs(Number(operation.payload?.openingAmount ?? 0)) >= 0.005) ||
    (operation.entity === 'wishlistItem' && ['purchase', 'unpurchase', 'delete'].includes(operation.type)) ||
    (operation.entity === 'recurringPayment' && operation.type === 'payEarly') ||
    (operation.entity === 'recurringOccurrence' && operation.type === 'settle'))
  const updateCommittedPools = () => {
    if (!data.stabilityRecovery) return
    // A bill settled, paused, or deleted in the queue changes what its bucket holds back.
    const stillReserved = (committed: number, bucket: string) =>
      Math.max(0, Math.round((committed - pendingBucketBills(dashboardData, bucket) + pendingBucketBills(data, bucket)) * 100) / 100)
    const { essentialsCommitted, growthCommitted, rewardsCommitted } = data.stabilityRecovery
    data.stabilityRecovery = {
      ...data.stabilityRecovery,
      essentialsCommitted: stillReserved(essentialsCommitted, 'Essentials'),
      rewardsCommitted: stillReserved(rewardsCommitted, 'Rewards'),
      ...(growthCommitted !== undefined && { growthCommitted: stillReserved(growthCommitted, 'Growth') }),
    }
  }

  const selectedMonth = MONTH_NAMES.indexOf(data.setting.selectedMonth) + 1
  const selectedRange = getCycleRangeDates(
    data.setting.selectedYear,
    selectedMonth || 1,
    data.setting.cycleDay,
  )
  const selectedStart = dateKey(selectedRange.start)
  const selectedEnd = dateKey(selectedRange.end)
  const inSelectedCycle = (transaction: Pick<Transaction, 'date'>) =>
    transaction.date >= selectedStart && transaction.date <= selectedEnd
  const stabilityPlanPoints = buildStabilityPlanPoints(
    dashboardData.stabilityRecovery?.target ?? data.setting.targetStabilityFund,
    dashboardData.setting.stabilityAlloc,
    settingsOperations.map(operation => ({
      createdAt: operation.createdAt,
      payload: operation.payload as Record<string, unknown> | undefined,
    })),
    dashboardData.stabilityRecovery?.planPoints,
    selectedEnd,
  )
  const projectRecovery = (
    baseCycleTransactions: Transaction[],
    projectedCycleTransactions: Transaction[],
    projectedBalance: number,
    earlier?: { base: Transaction[]; projected: Transaction[] },
  ) => {
    if (!data.stabilityRecovery) return
    // The target comes from the plan points: a past cycle keeps the one it ended with.
    data.stabilityRecovery = projectStabilityRecovery({
      recovery: data.stabilityRecovery,
      baseTransactions: baseCycleTransactions,
      projectedTransactions: projectedCycleTransactions,
      projectedBalance,
      planPoints: stabilityPlanPoints,
      currentCycleKey: `${data.setting.selectedYear}-${String(selectedMonth).padStart(2, '0')}`,
      cycleDay: data.setting.cycleDay,
      earlier,
    })
  }

  if (!hasTransactionProjection) {
    // A queued limit/category edit or paused/deleted bill changes spending-limit progress even
    // when no transaction moved, so Settings, Plan, and the dashboard agree before sync.
    if (hasRecurringScheduleProjection || activeOps.some(operation => operation.entity === 'category')) {
      data.categoryLimitProgress = projectCategoryLimitProgress({
        progress: data.categoryLimitProgress ?? [],
        activeOps,
        cycleTransactions: transactions.filter(inSelectedCycle),
        pendingBills: data.activeRecurringPayments.filter(payment =>
          payment.isActiveSchedule !== false && (payment.status === 'Pending' || payment.status === 'PartiallyPaid')),
        selectedStart,
        selectedEnd,
        today: financialDate(),
      })
    }
    if (hasRecurringScheduleProjection) updateCommittedPools()
    if (hasSettingsProjection) {
      const income = transactions.filter(row => inSelectedCycle(row) && isReportableIncome(row))
      applyPlannedShares(data, dashboardData, activeOps, income, income, selectedEnd)
    }
    if (hasSettingsProjection && data.stabilityRecovery) {
      const cycleTransactions = transactions.filter(inSelectedCycle)
      projectRecovery(cycleTransactions, cycleTransactions, data.stabilityRecovery.currentBalance)
      const stability = data.categories.find(category => category.name.toLowerCase() === 'stability')
      data.stats.stabilityPercentReached = stabilityReached(data, stability?.remaining)
    }
    return data
  }

  // The server's plan: the projection advances it through queued settings changes in queue order.
  const incomeAllocations: IncomeAllocations = {
    essentialsAlloc: dashboardData.setting.essentialsAlloc,
    growthAlloc: dashboardData.setting.growthAlloc,
    stabilityAlloc: dashboardData.setting.stabilityAlloc,
    rewardsAlloc: dashboardData.setting.rewardsAlloc,
  }

  // The outbox projection already models add/update/delete, bulk restore/delete, recurring
  // settlement, pay-early, and wishlist-linked rows. Recomputing from that one projected list
  // keeps old-date/new-date transitions and every queue state on the same path.
  const projectedTransactions = applyOpsToList(transactions, activeOps, 'transaction', {
    incomeAllocations,
    incomePlanHistory: dashboardData.setting.planHistory,
    cycleDay: data.setting.cycleDay,
  })
    .filter(transaction => !transaction.isPendingDelete)
  const baseCycleTransactions = transactions.filter(inSelectedCycle)
  const projectedCycleTransactions = projectedTransactions.filter(inSelectedCycle)
  const bucketTransactions = (items: Transaction[]) => {
    // Generated income rows used to ask the whole list whether each parent had a split child.
    // The dashboard is already replaying a large list here, so make that relationship a single
    // pass instead of an O(n²) nested scan.
    const splitParentIds = new Set(
      items
        .map(item => {
          const id = String(item.id)
          const marker = id.indexOf('-split-')
          return marker > 0 ? id.slice(0, marker) : null
        })
        .filter((id): id is string => id !== null),
    )
    return items.filter(transaction =>
      !transaction.ledgerCategory.toLowerCase().startsWith('incomesplit:') ||
      !splitParentIds.has(String(transaction.id)))
  }
  const baseBucketTransactions = bucketTransactions(baseCycleTransactions)
  const projectedBucketTransactions = bucketTransactions(projectedCycleTransactions)
  const baseCarryTransactions = bucketTransactions(transactions.filter(transaction => transaction.date < selectedStart))
  const projectedCarryTransactions = bucketTransactions(projectedTransactions.filter(transaction => transaction.date < selectedStart))
  applyPlannedShares(
    data, dashboardData, activeOps,
    baseCycleTransactions.filter(isReportableIncome),
    projectedCycleTransactions.filter(isReportableIncome),
    selectedEnd,
  )
  applyChangedBillPayments(data, transactions, projectedTransactions)
  data.categories = projectCycleAccounts(data.categories, transactions, projectedTransactions, selectedEnd)
  const buckets = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
  const bucketDeltas = new Map<string, number>()

  for (const bucket of buckets) {
    const delta = netBucketAmount(projectedBucketTransactions, bucket) -
      netBucketAmount(baseBucketTransactions, bucket)
    const carryDelta = netBucketAmount(projectedCarryTransactions, bucket) - netBucketAmount(baseCarryTransactions, bucket)
    bucketDeltas.set(bucket, delta + carryDelta)
    const category = data.categories.find(item => item.name.toLowerCase() === bucket.toLowerCase())
    if (!category) continue
    // Whole cents, as the server sends them: what is left over from adding could read as a balance
    // just under zero.
    category.budget = roundMoney(category.budget + carryDelta)
    category.netChange = roundMoney(category.netChange + delta)
    category.remaining = roundMoney(category.remaining + delta + carryDelta)
    category.spent = roundMoney(projectedCycleTransactions
      .filter(transaction =>
        isReportableOutflow(transaction) &&
        transaction.ledgerCategory.toLowerCase() === bucket.toLowerCase())
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0))
    category.incomeAllocated = roundMoney(projectedBucketTransactions
      .filter(transaction => transaction.amount > 0 && (
        transaction.ledgerCategory.toLowerCase().startsWith('incomesplit:') ||
        transaction.ledgerCategory.toLowerCase().startsWith('transfer:income->')))
      .reduce((sum, transaction) => sum + netBucketAmount([transaction], bucket), 0))
  }

  data.stats.totalBalance = roundMoney(data.stats.totalBalance + (bucketDeltas.get('Essentials') || 0) +
    (bucketDeltas.get('Stability') || 0) +
    (bucketDeltas.get('Rewards') || 0))
  data.stats.monthlyInflow = projectedCycleTransactions.filter(isReportableInflow)
    .reduce((sum, transaction) => sum + transaction.amount, 0)
  data.stats.monthlyExpenses = projectedCycleTransactions.filter(isReportableOutflow)
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)
  data.stats.monthlyIncome = projectedCycleTransactions.filter(isReportableIncome)
    .reduce((sum, transaction) => sum + transaction.amount, 0)
  const baseBreakdown = buildReportBreakdown(baseCycleTransactions)
  const projectedBreakdown = buildReportBreakdown(projectedCycleTransactions)
  const existingBreakdownLabels = new Map(
    (data.monthlyCategoryBreakdown || []).map(item => [item.category.toLocaleLowerCase(), item.category]),
  )
  data.monthlyCategoryBreakdown = projectedBreakdown.map(item => ({
    ...item,
    category: existingBreakdownLabels.get(item.category.toLocaleLowerCase()) || item.category,
  }))
  const applyBreakdownDelta = (existing: DashboardData['monthlyCategoryBreakdown']) => {
    const values = new Map(existing.map(item => [item.category.toLocaleLowerCase(), { ...item }]))
    const base = new Map(baseBreakdown.map(item => [item.category.toLocaleLowerCase(), item.amount]))
    const projected = new Map(projectedBreakdown.map(item => [item.category.toLocaleLowerCase(), item]))
    for (const key of new Set([...base.keys(), ...projected.keys()])) {
      const delta = (projected.get(key)?.amount || 0) - (base.get(key) || 0)
      const current = values.get(key)
      const amount = (current?.amount || 0) + delta
      if (amount <= 0) values.delete(key)
      else values.set(key, { category: current?.category || projected.get(key)?.category || key, amount })
    }
    return [...values.values()].sort((left, right) => right.amount - left.amount || left.category.localeCompare(right.category))
  }
  data.last3CategoryBreakdown = applyBreakdownDelta(data.last3CategoryBreakdown || [])
  data.last6CategoryBreakdown = applyBreakdownDelta(data.last6CategoryBreakdown || [])
  if (selectedStart <= financialDate()) {
    data.yearlyCategoryBreakdown = applyBreakdownDelta(data.yearlyCategoryBreakdown || [])
  }
  data.cycleSummaryInsights = buildCycleSummaryInsights(
    projectedCycleTransactions,
    selectedRange.start,
    selectedRange.end,
  )

  // Each trend point holds the balances at the end of its own cycle, so it moves by exactly the
  // queued changes dated on or before that end. Shifting every point from the selected cycle
  // on left a backdated change out of the earlier points and pulled a later-dated one into them.
  const baseTimeline = bucketTransactions(transactions)
  const projectedTimeline = bucketTransactions(projectedTransactions)
  const trendDeltaByCycle = new Map<string, Record<(typeof buckets)[number], number>>()
  const trendDeltaThrough = (cycleKey: string) => {
    const cached = trendDeltaByCycle.get(cycleKey)
    if (cached) return cached
    const [year, month] = cycleKey.split('-').map(Number)
    const delta = { Essentials: 0, Growth: 0, Stability: 0, Rewards: 0 }
    if (year && month) {
      const end = dateKey(getCycleRangeDates(year, month, data.setting.cycleDay).end)
      const before = baseTimeline.filter(transaction => transaction.date <= end)
      const after = projectedTimeline.filter(transaction => transaction.date <= end)
      for (const bucket of buckets) delta[bucket] = netBucketAmount(after, bucket) - netBucketAmount(before, bucket)
    }
    trendDeltaByCycle.set(cycleKey, delta)
    return delta
  }
  const adjustTrend = (points: DashboardData['trendPoints']) => points.map(point => {
    const delta = trendDeltaThrough(point.cycleKey)
    if (buckets.every(bucket => delta[bucket] === 0)) return point
    const { balances } = point
    return {
      ...point,
      balance: roundMoney(point.balance + delta.Growth),
      ...(balances && { balances: {
        Essentials: roundMoney(balances.Essentials + delta.Essentials),
        Growth: roundMoney(balances.Growth + delta.Growth),
        Stability: roundMoney(balances.Stability + delta.Stability),
        Rewards: roundMoney(balances.Rewards + delta.Rewards),
      } }),
    }
  })
  data.trendPoints = adjustTrend(data.trendPoints)
  data.last3TrendPoints = adjustTrend(data.last3TrendPoints)
  data.last6TrendPoints = adjustTrend(data.last6TrendPoints)
  data.allTimeTrendPoints = adjustTrend(data.allTimeTrendPoints ?? [])

  const growth = data.categories.find(category => category.name.toLowerCase() === 'growth')
  data.stats.growthPercentAchieved = growth && growth.target > 0
    ? Math.max(0, growth.netChange / growth.target)
    : 0

  // A completed outbox operation can still be present when the refreshed ledger arrives.
  const baseTransactionIds = new Set(transactions.map(transaction => String(transaction.id)))
  // Occurrence state is also visible independently from its projected Ledger row. In the order it was
  // done: a bill can be skipped, brought back and skipped again before any of it is sent.
  for (const operation of [...activeOps].sort((left, right) => left.createdAt - right.createdAt)) {
    const undone = undoneSkip(operation)
    if (undone) {
      projectUndoneSkip(data, operation, undone)
      continue
    }
    if (operation.entity !== 'recurringOccurrence' || operation.type !== 'settle') continue
    const result = operation.payload?.resultTransaction
    if (operation.isCompleted && result && typeof result === 'object' && 'id' in result &&
      baseTransactionIds.has(String(result.id))) continue

    const paymentId = typeof operation.payload?.recurringPaymentId === 'string'
      ? operation.payload.recurringPaymentId
      : ''
    const occurrenceDate = typeof operation.payload?.occurrenceDate === 'string'
      ? operation.payload.occurrenceDate
      : ''
    const index = data.activeRecurringPayments.findIndex(payment =>
      payment.recurringPaymentId === paymentId && payment.dueDate === occurrenceDate)
    const existing = index >= 0 ? data.activeRecurringPayments[index] : undefined
    if (existing && existing.status !== 'Pending' && existing.status !== 'PartiallyPaid') continue

    // A prior-cycle bill has an alert but no selected-cycle row, so its figures come from the alert:
    // the server sends what is still owed as the alert's (positive) amount beside what was paid.
    const notiIndex = data.pendingNotifications.findIndex(notification =>
      notification.recurringPaymentId === paymentId && notification.billingDate === occurrenceDate)
    const noti = notiIndex >= 0 ? data.pendingNotifications[notiIndex] : undefined
    const notiPaid = noti?.paidAmount ?? 0
    // An explicit amount that does not cover what is left is a part payment, and the server will
    // answer PartiallyPaid. Projecting Paid there showed the bill as settled for as long as the
    // queue held, then visibly undid itself on the next refresh.
    const requestedAmount = typeof operation.payload?.amount === 'number' ? operation.payload.amount : undefined
    const scheduled = existing
      ? Math.abs(existing.scheduledAmount ?? existing.amount ?? 0)
      : noti ? notiPaid + Math.abs(noti.amount) : 0
    const alreadyPaid = existing ? existing.paidAmount ?? 0 : notiPaid
    const variableFinal = operation.payload?.confirmVariable === true && requestedAmount != null
    const coversRemainder = variableFinal || requestedAmount == null
      || scheduled <= 0
      || alreadyPaid + requestedAmount >= scheduled - 0.005
    const status = operation.payload?.status === 'Discarded'
      ? 'Discarded'
      : coversRemainder ? 'Paid' : 'PartiallyPaid'

    if (index >= 0 && existing) {
      const paymentAmount = requestedAmount ?? Math.abs(existing.remainingAmount ?? existing.amount ?? 0)
      const paidAmount = status === 'Discarded' ? alreadyPaid : alreadyPaid + paymentAmount
      const scheduledAmount = variableFinal ? Math.round(paidAmount * 100) / 100 : existing.scheduledAmount ?? existing.amount
      const remainingAmount = scheduledAmount == null
        ? undefined
        : Math.max(0, Math.abs(scheduledAmount) - paidAmount)
      data.activeRecurringPayments[index] = {
        ...existing,
        status,
        isPaid: status === 'Paid',
        isDiscarded: status === 'Discarded',
        paidAmount,
        // The server sends the still-owed figure as the row's amount while a bill is part paid, so
        // the projection has to narrow it the same way or committed-money totals disagree.
        scheduledAmount: scheduledAmount ?? undefined,
        remainingAmount,
        amount: status === 'PartiallyPaid' ? remainingAmount ?? null : scheduledAmount,
        paidDate: status === 'Paid' && typeof operation.payload?.paidDate === 'string'
          ? operation.payload.paidDate
          : null,
        skipTransactionId: status === 'Discarded' ? settledTransactionId(operation.payload) : undefined,
      }
    }
    // A part-paid bill still needs reviewing, so its prompt stays with the remaining amount.
    if (status === 'PartiallyPaid') {
      if (noti) {
        const paidAmount = alreadyPaid + (requestedAmount ?? 0)
        data.pendingNotifications[notiIndex] = {
          ...noti,
          amount: Math.max(0, scheduled - paidAmount),
          paidAmount,
          status: 'PartiallyPaid',
        }
      }
    } else {
      if (status === 'Discarded') projectSkippedBill(data, noti, settledTransactionId(operation.payload))
      data.pendingNotifications = data.pendingNotifications.filter(notification =>
        notification.recurringPaymentId !== paymentId || notification.billingDate !== occurrenceDate)
    }
  }

  const pendingBills = data.activeRecurringPayments.filter(payment =>
    payment.isActiveSchedule !== false && (payment.status === 'Pending' || payment.status === 'PartiallyPaid'))
  data.categoryLimitProgress = projectCategoryLimitProgress({
    progress: data.categoryLimitProgress ?? [],
    activeOps,
    cycleTransactions: projectedCycleTransactions,
    pendingBills,
    selectedStart,
    selectedEnd,
    today: financialDate(),
  })

  const stabilityDelta = bucketDeltas.get('Stability') || 0
  if (data.stabilityRecovery) {
    updateCommittedPools()
    projectRecovery(
      baseCycleTransactions,
      projectedCycleTransactions,
      Math.round((data.stabilityRecovery.currentBalance + stabilityDelta) * 100) / 100,
      { base: baseCarryTransactions, projected: projectedCarryTransactions },
    )
  }
  const stability = data.categories.find(category => category.name.toLowerCase() === 'stability')
  data.stats.stabilityPercentReached = stabilityReached(data, stability?.remaining)

  return data
}
