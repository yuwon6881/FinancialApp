import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLedgerFilters, type UseLedgerFiltersOptions } from './useLedgerFilters'

describe('live search in this cycle', () => {
  const originalUrl = window.location.href
  beforeEach(() => {
    vi.useFakeTimers()
    window.history.replaceState(null, '', '/activity')
  })
  afterEach(() => {
    window.history.replaceState(null, '', originalUrl)
    vi.useRealTimers()
  })

  const addressSearch = () => new URLSearchParams(window.location.search).get('search')
    ?? new URLSearchParams(window.location.search).get('q')
  const open = (extra: Partial<UseLedgerFiltersOptions> = {}) => {
    const onRouteStateChange = vi.fn()
    const view = renderHook((props: Partial<UseLedgerFiltersOptions>) => useLedgerFilters({
      categories: [], showAllCycles: false, cyclesRange: 'monthly', setCurrentPage: vi.fn(), onRouteStateChange, ...extra, ...props,
    } as UseLedgerFiltersOptions), { initialProps: {} })
    onRouteStateChange.mockClear()
    return { ...view, onRouteStateChange }
  }
  const type = (result: { current: ReturnType<typeof useLedgerFilters> }, text: string) =>
    act(() => result.current.setSearchTerm(text))

  it('tells the app once per burst of typing, while the list follows every character', () => {
    const { result, onRouteStateChange } = open()

    for (const text of ['c', 'co', 'cof']) {
      type(result, text)
      expect(result.current.searchTerm).toBe(text)
      act(() => { vi.advanceTimersByTime(100) })
    }
    expect(onRouteStateChange).not.toHaveBeenCalled()

    act(() => { vi.advanceTimersByTime(250) })
    expect(onRouteStateChange).toHaveBeenCalledTimes(1)
    expect(onRouteStateChange).toHaveBeenCalledWith(expect.objectContaining({ search: 'cof' }))
    expect(addressSearch()).toBe('cof')
  })

  it('writes any other filter at once, together with what has been typed', () => {
    const { result, onRouteStateChange } = open()

    type(result, 'cof')
    act(() => result.current.setSelectedStartDate('2026-08-01'))

    expect(onRouteStateChange).toHaveBeenCalledTimes(1)
    expect(onRouteStateChange).toHaveBeenCalledWith(expect.objectContaining({ search: 'cof', startDate: '2026-08-01' }))
  })

  it('does not put back an earlier search when its echo arrives behind the typing', () => {
    const { result, rerender } = open()
    type(result, 'cof')
    act(() => { vi.advanceTimersByTime(250) })
    type(result, 'coffee')

    rerender({ incomingSearch: 'cof' })

    expect(result.current.searchTerm).toBe('coffee')
  })

  it('still follows a link that opens the Ledger with a search of its own', () => {
    const { result, rerender } = open()
    type(result, 'cof')
    act(() => { vi.advanceTimersByTime(250) })
    rerender({ incomingSearch: 'cof' })

    rerender({ incomingSearch: 'rent' })

    expect(result.current.searchTerm).toBe('rent')
  })

  it('keeps an unwritten search when the page closes, unless the address has moved on', () => {
    const staying = open()
    type(staying.result, 'cof')
    staying.unmount()
    expect(addressSearch()).toBe('cof')

    const leaving = open()
    type(leaving.result, 'rent')
    window.history.replaceState(null, '', '/today')
    leaving.unmount()
    expect(window.location.pathname + window.location.search).toBe('/today')
  })
})
