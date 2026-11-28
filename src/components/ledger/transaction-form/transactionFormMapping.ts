import { computeIncomeLedgerCategory, type IncomeSplitPlan } from '../../../lib/incomeSplit'
import { isStabilityReloadFormDrawdown } from '../../../lib/stabilityRecovery'
import { STABILITY_RECOVERY_PLAN_CYCLES } from '../../../lib/stabilityRecoveryPacing'
import type { TransactionFormState } from './transactionFormReducer'

export const getTodayDateString = () => {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function mapFormToTransaction(
  state: TransactionFormState,
  options: IncomeSplitPlan & {
    recoveryTopUp?: number
    /** True when the form is a card purchase near a statement close, where the switch applies. */
    cardNearClose?: boolean
  },
) {
  const parsedAmount = parseFloat(state.amount)
  let finalAmount = parsedAmount
  let finalLedgerCategory: string = state.ledgerCategory

  if (state.ledgerCategory === 'AccountMove') {
    finalAmount = Math.abs(parsedAmount)
    finalLedgerCategory = 'AccountMove'
  } else if (state.transactionType === 'outflow') {
    finalAmount = -Math.abs(parsedAmount)
  } else if (state.transactionType === 'inflow') {
    finalAmount = Math.abs(parsedAmount)
  } else if (state.transactionType === 'transfer') {
    finalAmount = Math.abs(parsedAmount)
    finalLedgerCategory = state.transferSource === state.transferTarget
      ? 'AccountMove'
      : `Transfer:${state.transferSource}->${state.transferTarget}`
  }

  const isIncome = state.transactionType === 'inflow' && state.ledgerCategory === 'Income'

  if (isIncome) {
    finalLedgerCategory = computeIncomeLedgerCategory({
      amount: finalAmount,
      essentialsAlloc: options.essentialsAlloc,
      growthAlloc: options.growthAlloc,
      stabilityAlloc: options.stabilityAlloc,
      rewardsAlloc: options.rewardsAlloc,
      stabilityBalance: options.stabilityBalance,
      stabilityTarget: options.stabilityTarget,
      stabilityOverflowRedirect: options.stabilityOverflowRedirect,
      recoveryTopUp: options.recoveryTopUp,
    })
  }

  const reloadIntent = isStabilityReloadFormDrawdown(state) ? state.stabilityReloadIntent : undefined
  return {
    description: state.description,
    amount: finalAmount,
    category: state.transactionType === 'transfer' || state.ledgerCategory === 'AccountMove' ? 'Transfer' : state.category,
    ledgerCategory: finalLedgerCategory,
    date: state.date,
    stabilityRecoveryTopUpAmount: isIncome ? Math.max(0, options.recoveryTopUp ?? 0) : undefined,
    stabilityReloadIntent: reloadIntent,
    stabilityRepaymentCycles: reloadIntent === 'Required'
      ? state.stabilityRepaymentCycles ?? STABILITY_RECOVERY_PLAN_CYCLES
      : undefined,
    // The income parent is a bucket-level source record. Its generated children carry the
    // four explicit receiving-account placements instead.
    accountId: isIncome ? undefined : (state.accountId || undefined),
    counterAccountId: state.transactionType === 'transfer' || state.ledgerCategory === 'AccountMove'
      ? state.counterAccountId || undefined
      : undefined,
    splitAccountIds: isIncome ? state.splitAccountIds : undefined,
    // Cleared whenever the switch no longer applies, so a purchase moved earlier in the period
    // cannot keep a stale mark.
    postsNextStatement: options.cardNearClose === true && state.postsNextStatement,
  }
}
