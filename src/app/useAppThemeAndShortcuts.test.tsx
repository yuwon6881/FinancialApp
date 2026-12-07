import { act, renderHook } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useState } from 'react'
import { useAppThemeAndShortcuts } from './useAppThemeAndShortcuts'

it('closes search on lock and keeps it closed on unlock', () => {
  const { result, rerender } = renderHook(({ isLocked }) => {
    const [showSearch, setShowSearch] = useState(false)
    useAppThemeAndShortcuts({ darkMode: false, token: 'test-token', isLocked, showSearch, setShowSearch })
    return showSearch
  }, { initialProps: { isLocked: false } })

  const pressSearchShortcut = () => act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, cancelable: true }))
  })

  pressSearchShortcut()
  expect(result.current).toBe(true)
  rerender({ isLocked: true })
  expect(result.current).toBe(false)
  pressSearchShortcut()
  expect(result.current).toBe(false)
  rerender({ isLocked: false })
  expect(result.current).toBe(false)
})
