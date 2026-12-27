import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('the search shortcut', () => {
  const setShowSearch = vi.fn()
  const mount = (showSearch = false) => renderHook(() =>
    useAppThemeAndShortcuts({ darkMode: false, token: 'test-token', isLocked: false, showSearch, setShowSearch }))
  const press = (init: KeyboardEventInit, target: EventTarget = window) => {
    const event = new KeyboardEvent('keydown', { key: 'k', bubbles: true, cancelable: true, ...init })
    act(() => { target.dispatchEvent(event) })
    return event
  }
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string> = {}) => {
    const element = document.createElement(tag)
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value))
    document.body.append(element)
    return element
  }

  beforeEach(() => setShowSearch.mockReset())
  afterEach(() => {
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('opens from a text field, where the browser would otherwise jump to its address bar', () => {
    mount()
    const event = press({ ctrlKey: true }, add('input'))
    expect(event.defaultPrevented).toBe(true)
    expect(setShowSearch).toHaveBeenCalledWith(true)
  })

  it('leaves Ctrl+K in a text field to the Mac, which deletes to the end of the line with it', () => {
    vi.stubGlobal('navigator', { platform: 'MacIntel' })
    mount()
    const input = add('input')
    expect(press({ ctrlKey: true }, input).defaultPrevented).toBe(false)
    expect(setShowSearch).not.toHaveBeenCalled()
    press({ metaKey: true }, input)
    expect(setShowSearch).toHaveBeenCalledWith(true)
  })

  it('never opens over a sheet, and still keeps the key from the browser', () => {
    mount()
    const sheet = add('div', { role: 'dialog', 'aria-modal': 'true' })
    expect(press({ ctrlKey: true }).defaultPrevented).toBe(true)
    expect(setShowSearch).not.toHaveBeenCalled()
    sheet.remove()
    press({ ctrlKey: true })
    expect(setShowSearch).toHaveBeenCalledWith(true)
  })

  it.each([{ shiftKey: true }, { altKey: true }])('leaves other shortcuts on the same key alone (%o)', modifier => {
    mount()
    expect(press({ ctrlKey: true, ...modifier }).defaultPrevented).toBe(false)
    expect(setShowSearch).not.toHaveBeenCalled()
  })

  it('leaves a press that search already used to close itself', () => {
    mount()
    const claim = (event: Event) => event.preventDefault()
    document.addEventListener('keydown', claim)
    press({ ctrlKey: true }, document.body)
    document.removeEventListener('keydown', claim)
    expect(setShowSearch).not.toHaveBeenCalled()
  })
})
