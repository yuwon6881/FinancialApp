import type { SavingsGoal } from '../../types'
import type { WireSavingsGoal, WireSavingsGoalCompletionResult, WireSavingsGoalFundingResult, WireSavingsGoalFundingUndoResult } from '../apiTypes'
import { deobfuscateAmount, deobfuscateSavingsGoal, deobfuscateTransaction, obfuscateAmount } from './amounts'
import { cachedGet, invalidateCache, jsonBody, request } from './client'

export function fetchSavingsGoals(signal?: AbortSignal): Promise<SavingsGoal[]> {
  return cachedGet('savings-goals', async () => {
    const data = await request<WireSavingsGoal[] | null>('/savings-goals', {
      errorMessage: 'Failed to fetch savings goals',
    })
    return (data || []).map(deobfuscateSavingsGoal)
  }, { signal, staleTime: 120_000 })
}

function toMutationBody(goal: Partial<SavingsGoal>) {
  return {
    ...goal,
    targetAmount: obfuscateAmount(goal.targetAmount ?? 0),
    earmarkedAmount: obfuscateAmount(goal.earmarkedAmount ?? 0),
  }
}

export async function addSavingsGoal(goal: Partial<SavingsGoal>, clientKey?: string): Promise<SavingsGoal> {
  const data = await request<WireSavingsGoal>('/savings-goals', {
    method: 'POST',
    // clientKey is the stable outbox op id: sending it lets the server dedupe a lost-response
    // retry to the already-created row instead of inserting a duplicate goal.
    // One edited before it was ever sent carries this device's own number, which is too long for the
    // server and would have the whole commitment refused.
    ...jsonBody({ ...toMutationBody(goal), id: undefined, ...(clientKey ? { clientKey } : {}) }),
    errorMessage: 'Failed to create savings goal',
  })
  invalidateCache()
  return deobfuscateSavingsGoal(data)
}

/**
 * `seen` is the commitment as it was when this edit was made. With it the server keeps what another
 * device changed since, such as a round completed there.
 */
export async function updateSavingsGoal(id: number, goal: SavingsGoal, seen?: SavingsGoal): Promise<SavingsGoal> {
  const data = await request<WireSavingsGoal>(`/savings-goals/${id}`, {
    method: 'PUT',
    ...jsonBody({ ...toMutationBody({ ...goal, id }), ...(seen ? { seen: toMutationBody({ ...seen, id }) } : {}) }),
    errorMessage: 'Failed to update savings goal',
  })
  invalidateCache()
  return deobfuscateSavingsGoal(data)
}

/** Answers with the commitment as the server held it, or nothing when it was already gone. */
export async function deleteSavingsGoal(id: number): Promise<SavingsGoal | undefined> {
  const deleted = await request<WireSavingsGoal | undefined>(`/savings-goals/${id}`, {
    method: 'DELETE',
    errorMessage: 'Failed to delete savings goal',
  })
  invalidateCache()
  return deleted ? deobfuscateSavingsGoal(deleted) : undefined
}

export interface ContributionOptions {
  /** What the caller saw set aside. When the server holds something else, nothing moves. */
  expectedEarmarkedAmount?: number
  /** Undo only: how far this cycle's funding should move back, when that is not the whole amount. */
  cycleFundingChange?: number
}

export interface ContributionResult {
  goal: SavingsGoal
  appliedAmount: number
  /** How far this cycle's funding moved. Absent from a server that predates it. */
  appliedCycleFunding?: number
}

/**
 * Positive tops the goal up from the free remainder; negative releases back to it.
 *
 * `appliedAmount` is the signed earmark change the server made. It can be smaller than `amount`:
 * a top-up stops at the target and a release stops at zero.
 */
export async function contributeToSavingsGoal(
  id: number,
  amount: number,
  { expectedEarmarkedAmount, cycleFundingChange }: ContributionOptions = {},
): Promise<ContributionResult> {
  const data = await request<WireSavingsGoal & { appliedAmount: string; appliedCycleFunding?: string }>(`/savings-goals/${id}/contribute`, {
    method: 'POST',
    ...jsonBody({
      amount: obfuscateAmount(amount),
      ...(expectedEarmarkedAmount !== undefined && { expectedEarmarkedAmount: obfuscateAmount(expectedEarmarkedAmount) }),
      ...(cycleFundingChange !== undefined && { cycleFundingChange: obfuscateAmount(cycleFundingChange) }),
    }),
    errorMessage: 'Failed to move money for this savings goal',
  })
  invalidateCache()
  return {
    goal: deobfuscateSavingsGoal(data),
    appliedAmount: deobfuscateAmount(data.appliedAmount),
    ...(data.appliedCycleFunding !== undefined && { appliedCycleFunding: deobfuscateAmount(data.appliedCycleFunding) }),
  }
}

/** Records pocket interest: credits `accountId` and raises the goal's earmark by the same amount, so free-to-spend does not move. */
export async function recordSavingsGoalInterest(
  id: number,
  amount: number,
  accountId: string,
  operationId: string,
): Promise<SavingsGoal> {
  const data = await request<WireSavingsGoal>(`/savings-goals/${id}/interest`, {
    method: 'POST',
    ...jsonBody({ amount: obfuscateAmount(amount), accountId, operationId }),
    errorMessage: 'Failed to record interest for this savings goal',
  })
  invalidateCache()
  return deobfuscateSavingsGoal(data)
}

export interface SavingsGoalFundingResult {
  actionId?: string | null
  goals: SavingsGoal[]
  totalGranted: number
  freeToSpend: number
}

/**
 * Runs the selected bucket's per-cycle waterfall server-side. Deliberately NOT routed through the
 * outbox: the distribution depends on the authoritative bucket balance, which only the server
 * knows, so this is an online-only action rather than an op that could replay against a stale balance.
 */
export async function fundSavingsGoalsForCycle(
  fundingBucket: import('../../types').SavingsGoalFundingBucket,
): Promise<SavingsGoalFundingResult> {
  const data = await request<WireSavingsGoalFundingResult>('/savings-goals/fund', {
    method: 'POST',
    ...jsonBody({ fundingBucket }),
    errorMessage: 'Failed to fund your goals for this cycle',
  })
  invalidateCache()
  return {
    actionId: data.actionId,
    goals: (data.goals || []).map(deobfuscateSavingsGoal),
    totalGranted: deobfuscateAmount(data.totalGranted),
    freeToSpend: deobfuscateAmount(data.freeToSpend),
  }
}

export async function restoreDeletedSavingsGoal(goal: SavingsGoal, clientKey: string): Promise<SavingsGoal> {
  const data = await request<WireSavingsGoal>('/savings-goals/restore', {
    method: 'POST',
    // Restore is the one request that carries the cycle tally, so it is obfuscated here like the
    // other amounts rather than in the shared mutation body.
    ...jsonBody({
      ...toMutationBody(goal),
      id: undefined,
      cycleFundedAmount: obfuscateAmount(goal.cycleFundedAmount ?? 0),
      clientKey,
    }),
    errorMessage: 'Failed to restore savings goal',
  })
  invalidateCache()
  return deobfuscateSavingsGoal(data)
}

export async function completeSavingsGoal(
  id: number,
  accountId?: string,
  transactionId?: string,
  postedAt?: string,
) {
  const data = await request<WireSavingsGoalCompletionResult>(`/savings-goals/${id}/complete`, {
    method: 'POST',
    ...jsonBody({ accountId, transactionId, postedAt }),
    errorMessage: 'Failed to complete savings goal',
  })
  invalidateCache()
  return {
    goal: deobfuscateSavingsGoal(data.goal),
    transaction: deobfuscateTransaction(data.transaction),
  }
}

export async function undoSavingsGoalsCycleFunding(actionId: string): Promise<SavingsGoal[]> {
  const data = await request<WireSavingsGoalFundingUndoResult>(`/savings-goals/fund/${encodeURIComponent(actionId)}/undo`, {
    method: 'POST',
    errorMessage: 'Failed to undo cycle goal funding',
  })
  invalidateCache()
  return (data.goals || []).map(deobfuscateSavingsGoal)
}
