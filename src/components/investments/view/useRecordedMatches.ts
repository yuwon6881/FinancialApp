import { useEffect, useState } from 'react'
import * as api from '../../../lib/api'
import type { InvestmentActivity, InvestmentCashFlow, InvestmentTransactionType } from '../../../types'

/**
 * What is already recorded for the scanned day, so a second scan of the same image can be noticed.
 * Best effort: offline or on an error there is simply nothing to compare with.
 */
export function useRecordedActivity(filters: { accountId: string; instrumentId: string; type: InvestmentTransactionType; date: string } | null): InvestmentActivity[] {
  const [items, setItems] = useState<InvestmentActivity[]>([])
  const { accountId = '', instrumentId = '', type, date } = filters ?? {}
  useEffect(() => {
    setItems([])
    if (!accountId || !instrumentId || !date) return
    const abort = new AbortController()
    api.fetchInvestmentActivity({ accountId, instrumentId, type, from: date, to: date, page: 1, pageSize: 50 }, abort.signal)
      .then(page => { if (!abort.signal.aborted) setItems(page?.items ?? []) })
      .catch(() => undefined)
    return () => abort.abort()
  }, [accountId, instrumentId, type, date])
  return items
}

export function useRecordedCashFlows(filters: { accountId: string; type: InvestmentCashFlow['type']; date: string } | null): InvestmentCashFlow[] {
  const [items, setItems] = useState<InvestmentCashFlow[]>([])
  const { accountId = '', type, date } = filters ?? {}
  useEffect(() => {
    setItems([])
    if (!accountId || !date) return
    const abort = new AbortController()
    api.fetchInvestmentCashFlows({ accountId, type, from: date, to: date, page: 1, pageSize: 50 }, abort.signal)
      .then(page => { if (!abort.signal.aborted) setItems(page?.items ?? []) })
      .catch(() => undefined)
    return () => abort.abort()
  }, [accountId, type, date])
  return items
}
