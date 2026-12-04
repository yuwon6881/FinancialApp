import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppContextValue } from '../../contexts/AppContext'
import { AppProvider } from '../../contexts/AppProvider'
import type { InvestmentAllocationOverview } from '../../types'
import * as api from '../../lib/api'
import { InvestmentPlanSection } from './InvestmentPlanSection'

vi.mock('../../lib/api', () => ({
  readCachedInvestmentAllocation: vi.fn(),
  fetchInvestmentAllocation: vi.fn(),
}))

const allocation: InvestmentAllocationOverview = {
  status: 'OnTrack',
  appCurrency: 'USD',
  plan: {
    usEquityTarget: 66,
    internationalExUsTarget: 10,
    bondsTarget: 24,
    watchDrift: 3,
    alertDrift: 5,
  },
  assignments: [],
  sleeves: [],
  recommendations: [],
  incompleteReasons: [],
  freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  availableCash: 0,
}

const context: AppContextValue = {
  hideSensitive: false,
  currency: 'USD',
  darkMode: false,
  activeSyncId: null,
  deletingId: null,
  isSyncing: false,
  isOffline: false,
  formatSensitive: value => `$${value}`,
  showToast: vi.fn(),
  guardSensitive: () => true,
  operations: [],
  queueMutation: vi.fn(),
}

describe('InvestmentPlanSection sliders', () => {
  beforeEach(() => {
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(allocation)
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValue(allocation)
  })

  it('keeps the first sleeve lock and uses a distinct slider color per sleeve', async () => {
    render(
      <AppProvider value={context}>
        <InvestmentPlanSection />
      </AppProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Locked' }))
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())
    const usLock = screen.getByRole('button', { name: 'Lock US Equity target' })
    fireEvent.click(usLock)

    expect(screen.getByRole('button', { name: 'Unlock US Equity target' })).toBeTruthy()
    const internationalLock = screen.getByRole('button', { name: 'Lock International ex-US target' }) as HTMLButtonElement
    expect(internationalLock.disabled).toBe(true)
    fireEvent.click(internationalLock)
    expect(screen.getByRole('button', { name: 'Unlock US Equity target' })).toBeTruthy()

    const fill = (name: string) => (screen.getByRole('slider', { name }) as HTMLInputElement).style.getPropertyValue('--range-color')
    expect(new Set([fill('US Equity target'), fill('International ex-US target'), fill('Bonds target')]).size).toBe(3)
    expect(fill('International ex-US target')).toBe('var(--color-amber-500)')
  })

  it('lets a keyboard user reorder classifications with the grip arrow keys', async () => {
    const withAssignments: InvestmentAllocationOverview = {
      ...allocation,
      assignments: [
        { instrumentId: 'fund-a', symbol: 'AAA', name: 'Fund A', sleeve: 'USEquity', order: 0 },
        { instrumentId: 'fund-b', symbol: 'BBB', name: 'Fund B', sleeve: 'Bonds', order: 1 },
      ],
    }
    const queueMutation = vi.fn(() => true)
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(withAssignments)
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValue(withAssignments)

    render(
      <AppProvider value={{ ...context, queueMutation }}>
        <InvestmentPlanSection />
      </AppProvider>,
    )

    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())
    const firstGrip = screen.getByRole('button', { name: /Reorder AAA\. Position 1 of 2/i })
    fireEvent.keyDown(firstGrip, { key: 'ArrowDown' })

    expect(queueMutation).toHaveBeenCalledWith(
      'investmentAllocationOrder',
      'update',
      'classification',
      expect.objectContaining({ instrumentIds: ['fund-b', 'fund-a'] }),
    )
    expect(screen.getByRole('button', { name: /Reorder BBB\. Position 1 of 2/i })).toBeTruthy()
  })

  it('shows an offline explanation instead of an endless spinner without a cached plan', () => {
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(null)

    render(
      <AppProvider value={{ ...context, isOffline: true }}>
        <InvestmentPlanSection />
      </AppProvider>,
    )

    expect(screen.getByText(/connect once to load your investment plan/i)).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('starts without groups and can save grouping independently of targets', () => {
    const emptyPlan = { ...allocation, plan: { groups: [], groupingEnabled: false, targetsEnabled: false, watchDrift: 3, alertDrift: 5 } }
    const queueMutation = vi.fn(() => true)
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={emptyPlan} /></AppProvider>)

    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
    // Targets wait for a group to divide money between.
    expect(screen.getByRole<HTMLButtonElement>('switch', { name: 'Use portfolio targets' }).disabled).toBe(true)
    fireEvent.click(screen.getByRole('switch', { name: 'Group investments' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add group' }))
    fireEvent.change(screen.getByRole('textbox', { name: 'Group name' }), { target: { value: 'Property' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add group' }))
    expect(screen.queryByRole('slider')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save investment plan' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: [expect.objectContaining({ label: 'Property', targetPercentage: 0 })],
      groupingEnabled: true,
      targetsEnabled: false,
    }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Property group' }))
    expect(screen.getByText(/No groups yet/)).toBeTruthy()
  })

  it('seeds an even mix when targets are turned on and starts it ready to edit', () => {
    const grouped = { ...allocation, plan: {
      groupingEnabled: true, targetsEnabled: false, watchDrift: 3, alertDrift: 5,
      groups: [
        { key: 'a1111111111111111111111111111111', label: 'Shares', targetPercentage: 0, forecastClass: null },
        { key: 'b2222222222222222222222222222222', label: 'Bonds', targetPercentage: 0, forecastClass: null },
        { key: 'c3333333333333333333333333333333', label: 'Cash', targetPercentage: 0, forecastClass: null },
      ],
    } }
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={grouped} /></AppProvider>)

    fireEvent.click(screen.getByRole('switch', { name: 'Use portfolio targets' }))
    const sliders = screen.getAllByRole<HTMLInputElement>('slider').slice(0, 3)
    expect(sliders.map(slider => Number(slider.value))).toEqual([34, 33, 33])
    expect(sliders[0].disabled).toBe(false)
  })

  it('matches the current mix and discards every unsaved change at once', () => {
    const held = { ...allocation, sleeves: [
      { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, value: 700, status: 'OnTrack' as const },
      { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, value: 100, status: 'OnTrack' as const },
      { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, value: 200, status: 'OnTrack' as const },
    ] }
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={held} /></AppProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Locked' }))
    fireEvent.click(screen.getByRole('button', { name: 'Match current mix' }))
    const us = screen.getByRole<HTMLInputElement>('slider', { name: 'US Equity target' })
    expect(us.value).toBe('70')
    fireEvent.click(screen.getByRole('switch', { name: 'Group investments' }))
    expect(screen.queryByRole('slider', { name: 'US Equity target' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }))
    expect(screen.getByRole('switch', { name: 'Group investments' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'US Equity target' }).value).toBe('66')
  })

  it('lets an assigned group be removed and undo puts its investments back', () => {
    const queueMutation = vi.fn(() => true)
    const assigned = { ...allocation, assignments: [
      { instrumentId: 'bnd', symbol: 'BND', name: 'Bonds fund', sleeve: 'Bonds', order: 0 },
    ] }
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={assigned} /></AppProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bonds group' }))
    expect(screen.getByText(/Saving moves BND to “Not sorted yet”/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save investment plan' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: [expect.objectContaining({ key: 'USEquity' }), expect.objectContaining({ key: 'InternationalExUS' })],
      undoSnapshot: expect.objectContaining({ restoreAssignments: [{ instrumentId: 'bnd', sleeve: 'Bonds' }] }),
    }))
  })

  it('projects a queued group removal after an earlier classification into that group', () => {
    const initialOverview = { ...allocation, assignments: [
      { instrumentId: 'bnd', symbol: 'BND', name: 'Bonds fund', order: 0 },
    ] }
    const operations: AppContextValue['operations'] = [
      { id: 'remove', entity: 'investmentPlan', type: 'update', targetId: 'three-fund', createdAt: 2, retryCount: 0,
        payload: { groups: [{ key: 'USEquity', label: 'US Equity', targetPercentage: 100, forecastClass: null }] } },
      { id: 'assign', entity: 'investmentAllocation', type: 'update', targetId: 'bnd', createdAt: 1, retryCount: 0,
        payload: { sleeve: 'Bonds' } },
    ]
    render(<AppProvider value={{ ...context, isOffline: true, operations }}><InvestmentPlanSection initialOverview={initialOverview} /></AppProvider>)
    expect(screen.getByRole('combobox', { name: 'Classify BND' }).textContent).toContain('Not sorted yet')
    expect(screen.queryByText(/Saving moves BND to “Not sorted yet”/)).toBeNull()
  })

  it('locks both drift sliders by default and unlocks individually', async () => {
    render(
      <AppProvider value={context}>
        <InvestmentPlanSection />
      </AppProvider>,
    )

    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())

    const watchSlider = screen.getByRole('slider', { name: 'Watch threshold, in percentage points' }) as HTMLInputElement
    const alertSlider = screen.getByRole('slider', { name: 'Off-target alert, in percentage points' }) as HTMLInputElement

    expect(watchSlider.disabled).toBe(true)
    expect(alertSlider.disabled).toBe(true)
    fireEvent.change(alertSlider, { target: { value: '7' } })
    expect(alertSlider.value).toBe('5')

    const unlockWatchBtn = screen.getByRole('button', { name: 'Unlock watch drift threshold' })
    const unlockAlertBtn = screen.getByRole('button', { name: 'Unlock alert drift threshold' })

    expect(unlockWatchBtn).toBeTruthy()
    expect(unlockAlertBtn).toBeTruthy()

    fireEvent.click(unlockWatchBtn)
    expect(watchSlider.disabled).toBe(false)
    expect(alertSlider.disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Lock watch drift threshold' })).toBeTruthy()

    fireEvent.change(watchSlider, { target: { value: '4' } })
    expect(watchSlider.value).toBe('4')

    fireEvent.click(screen.getByRole('button', { name: 'Lock watch drift threshold' }))
    expect(watchSlider.disabled).toBe(true)

    fireEvent.click(unlockAlertBtn)
    expect(alertSlider.disabled).toBe(false)
    expect(watchSlider.disabled).toBe(true)
    fireEvent.change(alertSlider, { target: { value: '7' } })
    expect(alertSlider.value).toBe('7')

    fireEvent.click(screen.getByRole('button', { name: 'Lock alert drift threshold' }))
    expect(alertSlider.disabled).toBe(true)
  })

  it('hides Discard and Save buttons when there are no unsaved changes', async () => {
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValueOnce(allocation)
    render(
      <AppProvider value={context}>
        <InvestmentPlanSection initialOverview={allocation} />
      </AppProvider>,
    )
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Save investment plan' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Discard changes' })).toBeNull()
  })
})
