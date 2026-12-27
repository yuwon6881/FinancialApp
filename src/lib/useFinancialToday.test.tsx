import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useFinancialToday } from './useFinancialToday'

const day = (date: Date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()]

beforeEach(() => {
  vi.useFakeTimers()
  // Ten seconds before midnight in Kuala Lumpur.
  vi.setSystemTime(new Date('2026-08-27T15:59:50Z'))
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})

it('moves every reader to the new day together, and keeps one date object for the whole day', () => {
  const first = renderHook(() => useFinancialToday())
  const second = renderHook(() => useFinancialToday())
  const before = first.result.current
  expect(day(before)).toEqual([2026, 8, 27])
  first.rerender()
  expect(first.result.current).toBe(before)

  act(() => vi.advanceTimersByTime(30_000))
  expect(day(first.result.current)).toEqual([2026, 8, 28])
  expect(second.result.current).toBe(first.result.current)
  first.unmount()
  second.unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('stays on the day a form was opened until the form has closed', () => {
  const { result, unmount } = renderHook(() => useFinancialToday())
  document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>'
  act(() => vi.advanceTimersByTime(10 * 60_000))
  expect(day(result.current)).toEqual([2026, 8, 27])

  document.body.innerHTML = ''
  act(() => vi.advanceTimersByTime(500))
  expect(day(result.current)).toEqual([2026, 8, 28])

  // A wait still running when the last reader leaves goes with it.
  vi.setSystemTime(new Date('2026-08-28T16:00:10Z'))
  document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>'
  act(() => vi.advanceTimersByTime(30_000))
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

it('starts from the current day after nothing has been reading it', () => {
  renderHook(() => useFinancialToday()).unmount()
  vi.setSystemTime(new Date('2026-09-05T04:00:00Z'))
  const { result, unmount } = renderHook(() => useFinancialToday())
  expect(day(result.current)).toEqual([2026, 9, 5])
  unmount()
})
