import { useEffect, useMemo, useState } from 'react'
import type { LedgerAccount } from '../../../../types'
import { balanceInputValue, planBucketUpdate, type BucketHold, type BucketUpdatePlan } from '../../../../lib/balanceUpdate'
import { roundMoney } from '../../../../lib/money'
import { formatCurrencyVal, maskCurrencyInput } from '../../../../lib/utils'

export interface UpdateBalancesBucket {
  bucket: LedgerAccount['bucket']
  /** Every account in the bucket, closed ones included. */
  accounts: LedgerAccount[]
  hold?: BucketHold
}

interface TypedBalance {
  value: string
  /** The recorded balance this was typed against, to notice one that moved while the sheet is open. */
  against: number
}

/**
 * The figures behind Update balances. Only what was typed is kept: an untouched account follows its
 * live balance, so a background sync can never turn into a change the user did not make.
 */
export function useUpdateBalancesView(isOpen: boolean, buckets: readonly UpdateBalancesBucket[], currency: string) {
  const [typed, setTyped] = useState<Record<string, TypedBalance>>({})

  useEffect(() => {
    if (!isOpen) setTyped({})
  }, [isOpen])

  const plans = useMemo<BucketUpdatePlan[]>(() => {
    const inputs = Object.fromEntries(Object.entries(typed).map(([id, entry]) => [id, entry.value]))
    return buckets
      .map(({ bucket, accounts, hold }) => planBucketUpdate({ bucket, accounts, inputs, hold, money: value => formatCurrencyVal(value, currency) }))
      .filter(plan => plan.lines.length > 0)
  }, [buckets, currency, typed])

  const valueOf = (account: LedgerAccount) => typed[account.id]?.value ?? balanceInputValue(account.remaining, account.kind)

  const change = (account: LedgerAccount, raw: string) => {
    const value = maskCurrencyInput(raw, valueOf(account))
    setTyped(previous => ({
      ...previous,
      [account.id]: { value, against: previous[account.id]?.against ?? roundMoney(account.remaining) },
    }))
  }

  /** Leaving a field blank, or back at the recorded balance, puts it back to following the record. */
  const settle = (account: LedgerAccount) => setTyped(previous => {
    const entry = previous[account.id]
    if (!entry || (entry.value.trim() && entry.value !== balanceInputValue(account.remaining, account.kind))) return previous
    return Object.fromEntries(Object.entries(previous).filter(([id]) => id !== account.id))
  })

  const movedSinceTyped = (account: LedgerAccount) => {
    const entry = typed[account.id]
    return entry !== undefined && Math.abs(entry.against - roundMoney(account.remaining)) >= 0.005
  }

  const changedPlans = plans.filter(plan => plan.changedCount > 0)
  return {
    plans,
    changedPlans,
    changedCount: changedPlans.reduce((sum, plan) => sum + plan.changedCount, 0),
    before: roundMoney(plans.reduce((sum, plan) => sum + plan.before, 0)),
    after: roundMoney(plans.reduce((sum, plan) => sum + plan.after, 0)),
    canSave: changedPlans.length > 0
      && plans.every(plan => !plan.error && plan.lines.every(line => !line.error && !line.isIncomplete)),
    valueOf,
    change,
    settle,
    movedSinceTyped,
  }
}
