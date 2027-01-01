import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isSwipeLocked } from '../../lib/swipeLock'
import { CycleSwitcher } from './CycleSwitcher'

vi.mock('../../lib/haptics', () => ({ triggerHaptic: vi.fn() }))

const renderSwitcher = (overrides: Partial<React.ComponentProps<typeof CycleSwitcher>> = {}) => {
  const onSelectPeriod = vi.fn()
  render(
    <CycleSwitcher
      selectedMonth="Aug"
      selectedYear={2026}
      availableYears={[2025, 2026]}
      cycleDay={28}
      onSelectPeriod={onSelectPeriod}
      currentCycleMonth="Aug"
      currentCycleYear={2026}
      surfaceLabel="Ledger"
      {...overrides}
    />,
  )
  return onSelectPeriod
}

describe('CycleSwitcher', () => {
  it('offers no way back while the current cycle is already selected', () => {
    renderSwitcher()

    expect(screen.queryByRole('button', { name: /Back to current cycle/ })).toBeNull()
  })

  it('returns to the current cycle from an older month', () => {
    const onSelectPeriod = renderSwitcher({ selectedMonth: 'Mar' })

    fireEvent.click(screen.getByRole('button', { name: /Back to current cycle/ }))
    expect(onSelectPeriod).toHaveBeenCalledWith('Aug', 2026)
  })

  it('returns to the current cycle from an older year', () => {
    const onSelectPeriod = renderSwitcher({ selectedYear: 2025 })

    fireEvent.click(screen.getByRole('button', { name: /Back to current cycle/ }))
    expect(onSelectPeriod).toHaveBeenCalledWith('Aug', 2026)
  })

  it('drops the cycle picker for a scope pinned to a whole year', () => {
    renderSwitcher({ periodMode: 'year' })

    expect(screen.queryByRole('combobox', { name: 'Ledger cycle' })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Ledger cycle year' })).toBeTruthy()
  })

  it('names no single cycle while the page spans them all, and offers the way back to one', async () => {
    const onPickCycle = vi.fn()
    const onSelectPeriod = renderSwitcher({ selectedMonth: 'Mar', onPickCycle })

    const picker = screen.getByRole('combobox', { name: 'Ledger cycle' }) as HTMLButtonElement
    expect(picker.textContent).toContain('All cycles')
    expect(picker.disabled).toBe(true)
    expect(screen.queryByRole('combobox', { name: 'Ledger cycle year' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Previous cycle' }) as HTMLButtonElement).disabled).toBe(true)
    // "Current cycle" would name a cycle too, and only one way back is needed.
    expect(screen.queryByRole('button', { name: /Back to current cycle/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Pick a cycle' }))
    expect(onPickCycle).toHaveBeenCalledOnce()
    expect(onSelectPeriod).not.toHaveBeenCalled()
  })

  it('leaves the keyboard on the picker once it can be used', async () => {
    function Page() {
      const [isAll, setIsAll] = useState(true)
      return (
        <CycleSwitcher
          selectedMonth="Aug" selectedYear={2026} availableYears={[2026]} cycleDay={28} onSelectPeriod={vi.fn()}
          currentCycleMonth="Aug" currentCycleYear={2026} surfaceLabel="Ledger"
          onPickCycle={isAll ? () => setIsAll(false) : undefined}
        />
      )
    }
    render(<Page />)
    fireEvent.click(screen.getByRole('button', { name: 'Pick a cycle' }))
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('combobox', { name: 'Ledger cycle' })))
  })

  it('steps one cycle at a time with the arrows, across a year', () => {
    const onSelectPeriod = renderSwitcher({ selectedMonth: 'Jan' })

    fireEvent.click(screen.getByRole('button', { name: 'Next cycle' }))
    expect(onSelectPeriod).toHaveBeenLastCalledWith('Feb', 2026)
    fireEvent.click(screen.getByRole('button', { name: 'Previous cycle' }))
    expect(onSelectPeriod).toHaveBeenLastCalledWith('Dec', 2025)
  })
})

describe('swiping the cycle picker', () => {
  const picker = () => screen.getAllByRole('combobox', { name: /^Ledger cycle/ })[0]
  const swipe = (dx: number, { dy = 0, from = 200, pointerType = 'touch' } = {}) => {
    const touch = { pointerId: 1, isPrimary: true, pointerType }
    const target = picker()
    fireEvent.pointerDown(target, { ...touch, clientX: from, clientY: 100 })
    fireEvent.pointerMove(target, { ...touch, clientX: from + dx / 2, clientY: 100 + dy / 2 })
    fireEvent.pointerMove(target, { ...touch, clientX: from + dx, clientY: 100 + dy })
    const wasLocked = isSwipeLocked()
    fireEvent.pointerUp(target, { ...touch, clientX: from + dx, clientY: 100 + dy })
    return wasLocked
  }

  it('moves to the next cycle on a swipe left and the previous one on a swipe right', () => {
    const onSelectPeriod = renderSwitcher({ selectedMonth: 'Mar' })

    // While it is being swiped, pull-to-refresh stands down.
    expect(swipe(-80)).toBe(true)
    expect(onSelectPeriod).toHaveBeenLastCalledWith('Apr', 2026)
    expect(isSwipeLocked()).toBe(false)
    swipe(80)
    expect(onSelectPeriod).toHaveBeenLastCalledWith('Feb', 2026)
    expect(onSelectPeriod).toHaveBeenCalledTimes(2)
  })

  it('moves a year at a time in a whole-year scope', () => {
    const onSelectPeriod = renderSwitcher({ periodMode: 'year' })

    swipe(80)
    expect(onSelectPeriod).toHaveBeenCalledWith('Aug', 2025)
  })

  it('does not open the list under the finger', () => {
    renderSwitcher()

    swipe(-80)
    fireEvent.click(picker())
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it.each([
    ['a scroll', -30, { dy: 90 }],
    ['a swipe from the screen edge', 80, { from: 8 }],
    ['a mouse drag', -80, { pointerType: 'mouse' }],
    ['a small wobble', -9, {}],
  ])('ignores %s', (_name, dx, options) => {
    const onSelectPeriod = renderSwitcher()

    swipe(dx, options)
    expect(onSelectPeriod).not.toHaveBeenCalled()
  })

  it('stops at the last cycle and while a cycle is loading', () => {
    const atEnd = renderSwitcher({ selectedMonth: 'Dec' })
    swipe(-80)
    expect(atEnd).not.toHaveBeenCalled()
    cleanup()

    const loading = renderSwitcher({ disabled: true })
    swipe(-80)
    expect(loading).not.toHaveBeenCalled()
  })

  it('hands pull-to-refresh back when the page is left in the middle of a swipe', () => {
    renderSwitcher()
    const touch = { pointerId: 1, isPrimary: true, pointerType: 'touch', clientY: 100 }
    fireEvent.pointerDown(picker(), { ...touch, clientX: 200 })
    fireEvent.pointerMove(picker(), { ...touch, clientX: 140 })
    expect(isSwipeLocked()).toBe(true)

    cleanup()
    expect(isSwipeLocked()).toBe(false)
  })
})

describe('the page under the cycle picker', () => {
  afterEach(() => vi.unstubAllGlobals())

  const page = () => {
    const element = document.createElement('div')
    const animate = vi.fn(() => ({ cancel: vi.fn() }))
    Object.assign(element, { animate })
    return { pageRef: { current: element }, animate }
  }
  const switcher = (props: Partial<React.ComponentProps<typeof CycleSwitcher>>) => (
    <CycleSwitcher
      selectedMonth="Aug"
      selectedYear={2026}
      availableYears={[2025, 2026]}
      cycleDay={28}
      onSelectPeriod={() => undefined}
      currentCycleMonth="Aug"
      currentCycleYear={2026}
      surfaceLabel="Ledger"
      {...props}
    />
  )
  const startOf = (animate: ReturnType<typeof page>['animate']) => JSON.stringify((animate.mock.lastCall as unknown[] | undefined)?.[0])

  it('slides in from the side the cycle came from, however it was changed', () => {
    const { pageRef, animate } = page()
    const view = render(switcher({ pageRef }))
    expect(animate).not.toHaveBeenCalled()

    view.rerender(switcher({ pageRef, selectedMonth: 'Sep' }))
    expect(startOf(animate)).toContain('translateX(32px)')
    view.rerender(switcher({ pageRef, selectedMonth: 'Dec', selectedYear: 2025 }))
    expect(startOf(animate)).toContain('translateX(-32px)')
  })

  it('stays still under reduced motion', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduced-motion'), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const { pageRef, animate } = page()
    const view = render(switcher({ pageRef }))

    view.rerender(switcher({ pageRef, selectedMonth: 'Sep' }))
    expect(animate).not.toHaveBeenCalled()
  })
})
