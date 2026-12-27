import type { InvestmentAllocationOverview, InvestmentAllocationSleeve, InvestmentGroup, InvestmentPlan, InvestmentPortfolio } from '../types'
import type { QueuedOp } from './outboxTypes'
import { getInvestmentGroups, groupingEnabled, hasActiveGroups, hasActiveTargets } from './investmentGroups'

type Assignment = { instrumentId: string; sleeve?: InvestmentAllocationSleeve }

export function groupHoldingValues(
  groups: readonly InvestmentGroup[],
  assignments: readonly Assignment[],
  holdings: NonNullable<InvestmentAllocationOverview['holdingValues']>,
) {
  const assignedSleeves = new Map(assignments.map(item => [item.instrumentId, item.sleeve]))
  const values = new Map<string, number | null>(groups.map(group => [group.key, 0]))
  for (const holding of holdings) {
    const sleeve = assignedSleeves.get(holding.instrumentId)
    if (!sleeve || !values.has(sleeve)) continue
    const value = values.get(sleeve)
    values.set(sleeve, value == null || holding.value == null ? null : value + holding.value)
  }
  return groups.map(group => ({ sleeve: group.key, value: values.get(group.key) ?? null }))
}

export function projectQueuedAllocation(value: InvestmentAllocationOverview, operations: readonly QueuedOp[]): InvestmentAllocationOverview {
  let { plan, assignments, archivedAssignments } = value
  for (const operation of [...operations].sort((left, right) => left.createdAt - right.createdAt)) {
    if (operation.type !== 'update' || !operation.payload) continue
    if (operation.entity === 'investmentPlan') {
      const { restoreAssignments, ...changes } = operation.payload
      delete changes.expectedPlan
      delete changes.undoSnapshot
      plan = { ...plan, ...changes } as InvestmentPlan
      const keys = new Set(getInvestmentGroups(plan).map(group => group.key))
      const restored = new Map((Array.isArray(restoreAssignments) ? restoreAssignments : [])
        .flatMap((item: { instrumentId?: unknown; sleeve?: unknown }) =>
          typeof item?.instrumentId === 'string' && typeof item.sleeve === 'string' && keys.has(item.sleeve)
            ? [[item.instrumentId, item.sleeve as InvestmentAllocationSleeve] as const] : []))
      const projectAssignment = <T extends Assignment>(item: T): T => {
        const sleeve = item.sleeve ? (keys.has(item.sleeve) ? item.sleeve : undefined) : restored.get(item.instrumentId)
        return sleeve === item.sleeve ? item : { ...item, sleeve }
      }
      assignments = assignments.map(projectAssignment)
      archivedAssignments = archivedAssignments?.map(projectAssignment)
    } else if (operation.entity === 'investmentAllocation') {
      const sleeve = operation.payload.sleeve as InvestmentAllocationSleeve | null | undefined
      if (sleeve != null && (!groupingEnabled(plan) || !getInvestmentGroups(plan).some(group => group.key === sleeve))) continue
      assignments = assignments.map(item => item.instrumentId === operation.targetId ? { ...item, sleeve: sleeve ?? undefined } : item)
    } else if (operation.entity === 'investmentAllocationOrder' && Array.isArray(operation.payload.instrumentIds)) {
      const positions = new Map(operation.payload.instrumentIds.map((id: string, index: number) => [id, index]))
      const placeOf = (item: { instrumentId: string; order: number }) => positions.get(item.instrumentId) ?? positions.size + item.order
      // Like the server, an investment the order does not name follows the ones it does.
      assignments = [...assignments].sort((left, right) => placeOf(left) - placeOf(right)).map((item, order) => ({ ...item, order }))
    }
  }
  return plan === value.plan && assignments === value.assignments ? value : { ...value, plan, assignments, archivedAssignments }
}

export function projectPortfolioAllocation(portfolio: InvestmentPortfolio, operations: readonly QueuedOp[]): InvestmentPortfolio {
  const original = portfolio.allocation
  const allocation = projectQueuedAllocation(original, operations)
  if (allocation === original) return portfolio

  const assignments = new Map(allocation.assignments.map(item => [item.instrumentId, item]))
  const instruments = portfolio.instruments.map(item => {
    const assignment = assignments.get(item.id)
    if (!assignment) return item
    return { ...item, allocationSleeve: assignment.sleeve, allocationOrder: assignment.order }
  })
  const groups = hasActiveGroups(allocation.plan) ? getInvestmentGroups(allocation.plan) : []
  const holdings = portfolio.holdings.map(item => ({ instrumentId: item.instrumentId, value: item.valueApp ?? null }))
  const totals = groupHoldingValues(groups, allocation.assignments, holdings)
  const activeTargets = hasActiveTargets(allocation.plan)
  const invested = holdings.some(item => item.value == null) ? null : holdings.reduce((sum, item) => sum + (item.value ?? 0), 0)
  const hasUnassigned = holdings.some(item => !groups.some(group => group.key === assignments.get(item.instrumentId)?.sleeve))
  const complete = invested != null && (!activeTargets || !hasUnassigned)
  const sleeves: InvestmentAllocationOverview['sleeves'] = groups.map((group, index) => {
    const value = totals[index].value
    const currentPercentage = complete && invested > 0 && value != null ? value / invested * 100 : undefined
    const drift = activeTargets && currentPercentage != null ? currentPercentage - group.targetPercentage : undefined
    const status = drift == null ? (activeTargets && !complete ? 'Incomplete' : 'NotStarted')
      : Math.abs(drift) >= allocation.plan.alertDrift ? 'Alert'
      : Math.abs(drift) >= allocation.plan.watchDrift ? 'Watch' : 'OnTrack'
    return {
      sleeve: group.key,
      label: group.label,
      targetPercentage: activeTargets ? group.targetPercentage : null,
      currentPercentage,
      value: value ?? undefined,
      driftPercentagePoints: drift,
      driftAmount: drift != null && invested != null && value != null ? value - invested * group.targetPercentage / 100 : undefined,
      status,
    }
  })
  const status = !activeTargets || holdings.length === 0 || invested === 0 ? 'NotStarted' : !complete ? 'Incomplete'
    : sleeves.some(item => item.status === 'Alert') ? 'Alert'
    : sleeves.some(item => item.status === 'Watch') ? 'Watch' : 'OnTrack'
  return {
    ...portfolio, instruments,
    allocation: {
      ...allocation, sleeves, status,
      recommendations: [], minimumContribution: undefined,
      // How to split the next deposit waits for the server. The usual deposit does not depend on
      // the plan, and the forecast is drawn from it.
      contributionPlan: allocation.contributionPlan && { ...allocation.contributionPlan, sleeves: [] },
      incompleteReasons: activeTargets ? ['Updated investment guidance will be available after the plan syncs.'] : [],
    },
  }
}
