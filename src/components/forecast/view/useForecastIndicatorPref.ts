import { useCallback, useState } from 'react'

const key = (account: string) => `forecast_indicators:${account}`

/** Per-account choice between marker icons and plain figures; icons are on until the user turns them off. */
export function useForecastIndicatorPref(account: string): [boolean, (show: boolean) => void] {
  const [show, setShowState] = useState(() => {
    try { return localStorage.getItem(key(account)) !== 'false' } catch { return true }
  })
  const setShow = useCallback((next: boolean) => {
    setShowState(next)
    try { localStorage.setItem(key(account), String(next)) } catch { /* the choice still holds for this session */ }
  }, [account])
  return [show, setShow]
}
