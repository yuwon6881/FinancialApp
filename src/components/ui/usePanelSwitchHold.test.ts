import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { usePanelSwitchHold } from './usePanelSwitchHold'

const boxAt = (top: number, bottom = top) => ({ top, bottom } as DOMRect)

describe('usePanelSwitchHold', () => {
  afterEach(() => vi.restoreAllMocks())

  it('brings a panel the reader has scrolled into back up to the pinned tab row before swapping it', () => {
    const onChange = vi.fn()
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    const { result } = renderHook(() => usePanelSwitchHold<string>(onChange))
    const area = document.createElement('div')
    const pinned = document.createElement('div')
    let areaTop = -900
    area.getBoundingClientRect = () => boxAt(areaTop)
    pinned.getBoundingClientRect = () => boxAt(56, 100)
    scrollBy.mockImplementation(options => { areaTop -= (options as ScrollToOptions).top ?? 0 })
    result.current.areaRef.current = area
    result.current.stickyRef.current = pinned

    act(() => result.current.change('history'))

    expect(scrollBy).toHaveBeenCalledWith({ top: -1000, behavior: 'instant' })
    expect(result.current.style).toEqual({ minHeight: window.innerHeight - 100 })
    expect(onChange).toHaveBeenCalledWith('history')
  })

  it('leaves the page alone when the panel already starts below the tab row', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined)
    const { result } = renderHook(() => usePanelSwitchHold<string>(vi.fn()))
    const area = document.createElement('div')
    const pinned = document.createElement('div')
    area.getBoundingClientRect = () => boxAt(300)
    pinned.getBoundingClientRect = () => boxAt(200, 244)
    result.current.areaRef.current = area
    result.current.stickyRef.current = pinned

    act(() => result.current.change('activity'))

    expect(scrollBy).not.toHaveBeenCalled()
    expect(result.current.style).toEqual({ minHeight: window.innerHeight - 300 })
  })
})
