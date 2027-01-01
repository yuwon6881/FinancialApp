import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useModalHistory } from './useModalHistory'

const open = (isOpen = true, onClose = vi.fn()) => ({
  onClose,
  ...renderHook(({ isOpen }) => useModalHistory(isOpen, onClose), { initialProps: { isOpen } }),
})

describe('useModalHistory', () => {
  beforeEach(() => window.history.replaceState(null, ''))

  it('gives Back to the newest modal alone', () => {
    const lower = open()
    const upper = open()
    expect([lower.result.current(), upper.result.current()]).toEqual([false, true])
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect([lower.onClose.mock.calls.length, upper.onClose.mock.calls.length]).toEqual([0, 1])
    upper.unmount()
    expect(lower.result.current()).toBe(true)
    lower.unmount()
  })

  // Quick add closing as Search opens left two entries for the one modal open: Back closed Search
  // only after it was pressed twice.
  it('takes over the entry of a modal that closed as it opened', async () => {
    const first = open()
    const entries = window.history.length
    const second = open(false)
    act(() => {
      first.rerender({ isOpen: false })
      second.rerender({ isOpen: true })
    })
    expect(window.history.length).toBe(entries)
    expect(second.result.current()).toBe(true)
    const entry = window.history.state.modalId
    // The first one's own clean-up must not take the entry from under the second.
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(window.history.state.modalId).toBe(entry)
    second.unmount()
    await waitFor(() => expect(window.history.state?.modalId).toBeUndefined())
  })
})
