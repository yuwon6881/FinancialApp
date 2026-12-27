import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

const editTargets = () => fireEvent.click(screen.getByRole('button', { name: 'Edit targets' }))
const slider = (name: string) => screen.getByRole<HTMLInputElement>('slider', { name })

describe('InvestmentPlanSection', () => {
  beforeEach(() => {
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(allocation)
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValue(allocation)
  })

  it('reads as plain numbers until Edit, and keeps Save and Cancel back until something changes', async () => {
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)

    expect(within(screen.getByRole('list', { name: 'Target mix' })).getAllByRole('listitem').map(row => row.textContent))
      .toEqual(['US Equity66%', 'International ex-US10%', 'Bonds24%'])
    expect(screen.getByText('Less than 3 points away')).toBeTruthy()
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('switch', { name: /^Keep/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /lock/i })).toBeNull()

    editTargets()
    expect(slider('US Equity target').disabled).toBe(false)
    expect(new Set(['US Equity', 'International ex-US', 'Bonds'].map(name => slider(`${name} target`).style.getPropertyValue('--range-color'))).size).toBe(3)
    expect(screen.queryByRole('button', { name: 'Save plan' })).toBeNull()

    fireEvent.change(slider('US Equity target'), { target: { value: '70' } })
    expect(screen.getByRole('button', { name: 'Save plan' })).toBeTruthy()
    // Back where it began is no change, and the slider stays in hand.
    fireEvent.change(slider('US Equity target'), { target: { value: '66' } })
    expect(slider('US Equity target').value).toBe('66')

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('shares a change across the others and holds the group marked Keep', () => {
    const queueMutation = vi.fn(() => true)
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)
    editTargets()
    fireEvent.click(screen.getByRole('switch', { name: 'Keep US Equity at 66%' }))
    // Two groups have to stay free, or nothing could move.
    expect(screen.getByRole<HTMLButtonElement>('switch', { name: 'Keep Bonds at 24%' }).disabled).toBe(true)
    expect(slider('US Equity target').disabled).toBe(true)
    fireEvent.change(slider('Bonds target'), { target: { value: '20' } })
    expect(slider('International ex-US target').value).toBe('14')
    expect(slider('US Equity target').value).toBe('66')

    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: [expect.objectContaining({ targetPercentage: 66 }), expect.objectContaining({ targetPercentage: 14 }), expect.objectContaining({ targetPercentage: 20 })],
    }))
    // Saving puts the sliders away and leaves the new numbers.
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('list', { name: 'Target mix' }).textContent).toContain('International ex-US14%')
  })

  it('shows and saves a plan kept in hundredths without rounding it', () => {
    const queueMutation = vi.fn(() => true)
    const thirds = { ...allocation, plan: {
      groupingEnabled: true, targetsEnabled: true, watchDrift: 2.5, alertDrift: 7.25,
      groups: [
        { key: 'a', label: 'Shares', targetPercentage: 33.34, forecastClass: null },
        { key: 'b', label: 'Bonds', targetPercentage: 33.33, forecastClass: null },
        { key: 'c', label: 'Cash', targetPercentage: 33.33, forecastClass: null },
      ],
    } }
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={thirds} /></AppProvider>)
    expect(screen.getByRole('list', { name: 'Target mix' }).textContent).toBe('Shares33.34%Bonds33.33%Cash33.33%')
    expect(screen.getByText('From 7.25 points')).toBeTruthy()

    editTargets()
    expect(screen.queryByRole('button', { name: 'Save plan' })).toBeNull()
    // Changing one drift boundary sends the untouched figures back exactly as they were saved.
    fireEvent.change(slider('Drifting from, in percentage points'), { target: { value: '4' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: thirds.plan.groups, watchDrift: 4, alertDrift: 7.25,
    }))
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
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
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

  it('matches the current mix and cancels every unsaved change at once', () => {
    const held = { ...allocation, sleeves: [
      { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, value: 700, status: 'OnTrack' as const },
      { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, value: 100, status: 'OnTrack' as const },
      { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, value: 200, status: 'OnTrack' as const },
    ] }
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={held} /></AppProvider>)
    editTargets()
    fireEvent.click(screen.getByRole('button', { name: 'Match current mix' }))
    expect(slider('US Equity target').value).toBe('70')
    fireEvent.click(screen.getByRole('switch', { name: 'Group investments' }))
    expect(screen.queryByRole('slider', { name: 'US Equity target' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('switch', { name: 'Group investments' }).getAttribute('aria-checked')).toBe('true')
    // Cancel puts the sliders away with the draft.
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('list', { name: 'Target mix' }).textContent).toContain('US Equity66%')
  })

  it('lets an assigned group be removed and undo puts its investments back', () => {
    const queueMutation = vi.fn(() => true)
    const assigned = { ...allocation, assignments: [
      { instrumentId: 'bnd', symbol: 'BND', name: 'Bonds fund', sleeve: 'Bonds', order: 0 },
    ] }
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={assigned} /></AppProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bonds group' }))
    expect(screen.getByText(/Saving moves BND to “Not sorted yet”/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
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

  it('sets both drift boundaries on one scale and never lets them cross', () => {
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)
    editTargets()
    const drifting = slider('Drifting from, in percentage points')
    const offTarget = slider('Off target from, in percentage points')
    expect([drifting.min, drifting.max]).toEqual([offTarget.min, offTarget.max])
    expect(offTarget.getAttribute('aria-valuetext')).toBe('5 percentage points')

    fireEvent.change(drifting, { target: { value: '20' } })
    expect([drifting.value, offTarget.value]).toEqual(['4', '5'])
    fireEvent.change(offTarget, { target: { value: '12' } })
    fireEvent.change(offTarget, { target: { value: '1' } })
    expect([drifting.value, offTarget.value]).toEqual(['4', '5'])
    expect(screen.getByText('Less than 4 points away')).toBeTruthy()
  })

  it('hides Cancel and Save when there are no unsaved changes', async () => {
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValueOnce(allocation)
    render(
      <AppProvider value={context}>
        <InvestmentPlanSection initialOverview={allocation} />
      </AppProvider>,
    )
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())
    expect(screen.queryByRole('button', { name: 'Save plan' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('lets the sliders move again when removing a group leaves nothing else free', () => {
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)
    editTargets()
    fireEvent.click(screen.getByRole('switch', { name: 'Keep US Equity at 66%' }))
    expect(slider('US Equity target').disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bonds group' }))

    expect(screen.queryByRole('slider', { name: 'Bonds target' })).toBeNull()
    expect(slider('US Equity target').disabled).toBe(false)
    fireEvent.change(slider('US Equity target'), { target: { value: '60' } })
    expect(slider('US Equity target').value).toBe('60')
    expect(slider('International ex-US target').value).toBe('40')
  })
})
