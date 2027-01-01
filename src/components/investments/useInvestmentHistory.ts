import { useEffect, useState } from 'react'
import type { InvestmentHistory } from '../../types'
import * as api from '../../lib/api'

const matchingCachedHistory = (currency?: string): InvestmentHistory | null => {
  const cached = api.readCachedInvestmentHistory()
  if (!cached) return null
  if (currency && cached.currency.toUpperCase() !== currency.toUpperCase()) return null
  return cached
}

/**
 * Loads the settled month-end history. `refreshToken` changes whenever the portfolio reloads
 * (an edit, a sync, a price update), so the history follows the same data without its own timer.
 */
export function useInvestmentHistory(refreshToken: number, currency?: string) {
  const [history, setHistory] = useState<InvestmentHistory | null>(() => matchingCachedHistory(currency))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(!history)
  const [retryAttempt, setRetryAttempt] = useState(0)

  useEffect(() => {
    const abort = new AbortController()
    setHistory(previous => (previous && currency && previous.currency.toUpperCase() !== currency.toUpperCase() ? null : previous))
    setLoading(true)
    api.fetchInvestmentHistory(abort.signal, currency)
      .then(result => {
        setHistory(result)
        setError('')
      })
      .catch((reason: unknown) => {
        if (reason instanceof DOMException && reason.name === 'AbortError') return
        setError(reason instanceof Error ? reason.message : 'Could not load investment history.')
      })
      .finally(() => {
        if (!abort.signal.aborted) setLoading(false)
      })
    return () => abort.abort()
  }, [refreshToken, retryAttempt, currency])

  return { history, error, loading, retry: () => setRetryAttempt(value => value + 1) }
}
