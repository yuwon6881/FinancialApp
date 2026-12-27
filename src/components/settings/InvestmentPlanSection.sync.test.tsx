import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppContextValue } from '../../contexts/AppContext'
import { AppProvider } from '../../contexts/AppProvider'
import type { InvestmentAllocationOverview } from '../../types'
import type { QueuedOp } from '../../lib/outbox'
import * as api from '../../lib/api'
import { InvestmentPlanSection } from './InvestmentPlanSection'

vi.mock('../../lib/api', () => ({
  readCachedInvestmentAllocation: vi.fn(),
  fetchInvestmentAllocation: vi.fn(),
}))

const SHARES = 'a1111111111111111111111111111111'
const BONDS = 'b2222222222222222222222222222222'

const allocation: InvestmentAllocationOverview = {
  status: 'OnTrack',
  appCurrency: 'USD',
  plan: {
    groups: [
      { key: SHARES, label: 'Shares', targetPercentage: 70, forecastClass: null },
      { key: BONDS, label: 'Bonds', targetPercentage: 30, forecastClass: null },
    ],
    groupingEnabled: true,
    targetsEnabled: true,
    watchDrift: 3,
    alertDrift: 5,
  },
  assignments: [
    { instrumentId: 'fund-a', symbol: 'AAA', name: 'Fund A', sleeve: SHARES, order: 0 },
    { instrumentId: 'fund-b', symbol: 'BBB', name: 'Fund B', sleeve: BONDS, order: 1 },
  ],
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
  confirm: vi.fn(),
  operations: [],
  failedOperations: [],
  queueMutation: vi.fn(() => true),
}

const classifyOp: QueuedOp = {
  id: 'classify', entity: 'investmentAllocation', type: 'update', targetId: 'fund-a',
  createdAt: 1, retryCount: 0, payload: { sleeve: BONDS, undoSnapshot: { sleeve: SHARES } },
}

const editTargets = () => fireEvent.click(screen.getByRole('button', { name: 'Edit targets' }))
const isEditing = () => screen.queryByRole('button', { name: 'Done' }) !== null

describe('InvestmentPlanSection sync outcomes', () => {
  beforeEach(() => {
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(allocation)
    vi.mocked(api.fetchInvestmentAllocation).mockResolvedValue(allocation)
  })

  it('puts a classification back when the server rejects it for good', async () => {
    const view = (value: Partial<AppContextValue>) => (
      <AppProvider value={{ ...context, ...value }}><InvestmentPlanSection /></AppProvider>
    )
    const { rerender } = render(view({ operations: [classifyOp] }))
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalled())
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Classify AAA' }).textContent).toContain('Bonds'))

    // A 4xx moves the op from the queue to failed work; no refresh follows.
    rerender(view({ operations: [], failedOperations: [{ ...classifyOp, lastError: 'Choose a valid group.' }] }))

    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Classify AAA' }).textContent).toContain('Shares'))
  })

  it('matches the mix after a queued classification moves the holding', async () => {
    const queueMutation = vi.fn(() => true)
    const valued = { ...allocation, holdingValues: [{ instrumentId: 'fund-a', value: 100 }] }
    render(<AppProvider value={{ ...context, queueMutation, operations: [classifyOp] }}>
      <InvestmentPlanSection initialOverview={valued} />
    </AppProvider>)

    editTargets()
    fireEvent.click(screen.getByRole('button', { name: 'Match current mix' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))

    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: [
        expect.objectContaining({ key: SHARES, targetPercentage: 1 }),
        expect.objectContaining({ key: BONDS, targetPercentage: 99 }),
      ],
    }))
  })

  it('names the holding in a classification so toasts and failed work can show it', async () => {
    const queueMutation = vi.fn(() => true)
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)

    fireEvent.click(screen.getByRole('combobox', { name: 'Classify AAA' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Bonds' }))

    expect(queueMutation).toHaveBeenCalledWith('investmentAllocation', 'update', 'fund-a', {
      sleeve: BONDS,
      symbol: 'AAA',
      groupLabel: 'Bonds',
      undoSnapshot: { sleeve: SHARES, symbol: 'AAA', groupLabel: 'Shares' },
    })
  })

  it('undoes a reorder to the order on screen, not a stale cached one', async () => {
    const stale = { ...allocation, assignments: [
      ...allocation.assignments,
      { instrumentId: 'fund-gone', symbol: 'OLD', name: 'Deleted fund', order: 2 },
    ] }
    vi.mocked(api.readCachedInvestmentAllocation).mockReturnValue(stale)
    const queueMutation = vi.fn(() => true)
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection /></AppProvider>)
    await waitFor(() => expect(screen.queryByText('OLD')).toBeNull())

    fireEvent.keyDown(screen.getByRole('button', { name: /Reorder AAA\. Position 1 of 2/i }), { key: 'ArrowDown' })

    expect(queueMutation).toHaveBeenCalledWith('investmentAllocationOrder', 'update', 'classification', {
      instrumentIds: ['fund-b', 'fund-a'],
      undoSnapshot: { instrumentIds: ['fund-a', 'fund-b'] },
    })
  })

  it('renames a group in place and keeps its key, share and investments', () => {
    const queueMutation = vi.fn(() => true)
    render(<AppProvider value={{ ...context, queueMutation }}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)

    fireEvent.click(screen.getByRole('button', { name: 'Rename Bonds group' }))
    const name = screen.getByRole<HTMLInputElement>('textbox', { name: 'Group name' })
    expect(name.value).toBe('Bonds')
    // Its own name is not a clash; another group's is.
    expect(screen.queryByText('A group already uses this name.')).toBeNull()
    fireEvent.change(name, { target: { value: ' shares ' } })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Rename' }).disabled).toBe(true)
    fireEvent.change(name, { target: { value: 'Safe money' } })
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))

    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Rename Safe money group' }))
    expect(screen.queryByText(/Saving moves/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentPlan', 'update', 'three-fund', expect.objectContaining({
      groups: [allocation.plan.groups![0], { ...allocation.plan.groups![1], label: 'Safe money' }],
      undoSnapshot: expect.objectContaining({ groups: allocation.plan.groups, restoreAssignments: [] }),
    }))
  })

  it('takes further moves and a corrected group while earlier ones are still on their way', async () => {
    const queueMutation = vi.fn(() => true)
    const three = { ...allocation, assignments: [...allocation.assignments, { instrumentId: 'fund-c', symbol: 'CCC', name: 'Fund C', order: 2 }] }
    const orderOp: QueuedOp = {
      id: 'order', entity: 'investmentAllocationOrder', type: 'update', targetId: 'classification',
      createdAt: 2, retryCount: 0, payload: { instrumentIds: ['fund-b', 'fund-a', 'fund-c'] },
    }
    render(<AppProvider value={{ ...context, queueMutation, operations: [classifyOp, orderOp] }}>
      <InvestmentPlanSection initialOverview={three} />
    </AppProvider>)

    fireEvent.keyDown(screen.getByRole('button', { name: /Reorder AAA\. Position 2 of 3/ }), { key: 'ArrowDown' })
    expect(queueMutation).toHaveBeenCalledWith('investmentAllocationOrder', 'update', 'classification',
      expect.objectContaining({ instrumentIds: ['fund-b', 'fund-c', 'fund-a'] }))

    fireEvent.click(screen.getByRole('combobox', { name: 'Classify AAA' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Shares' }))
    expect(queueMutation).toHaveBeenCalledWith('investmentAllocation', 'update', 'fund-a', expect.objectContaining({ sleeve: SHARES }))
  })

  it('puts the sliders away and the saved mix back after its edits are cancelled', () => {
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={allocation} /></AppProvider>)

    editTargets()
    fireEvent.change(screen.getByRole('slider', { name: 'Shares target' }), { target: { value: '60' } })
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(isEditing()).toBe(false)
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('list', { name: 'Target mix' }).textContent).toBe('Shares70%Bonds30%')
  })

  it('keeps a hundredth slider step while a decimal mix passes through whole percents', () => {
    const decimal = { ...allocation, plan: { ...allocation.plan, groups: [
      { key: SHARES, label: 'Shares', targetPercentage: 66.67, forecastClass: null },
      { key: BONDS, label: 'Bonds', targetPercentage: 33.33, forecastClass: null },
    ] } }
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={decimal} /></AppProvider>)
    editTargets()
    const shares = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Shares target' })

    fireEvent.change(shares(), { target: { value: '60' } })
    expect(shares().step).toBe('0.01')
    fireEvent.change(shares(), { target: { value: '60.5' } })

    expect(shares().value).toBe('60.5')
    expect(screen.getByRole<HTMLInputElement>('slider', { name: 'Bonds target' }).value).toBe('39.5')
  })

  it('opens a newly enabled mix for editing and settles it once it is saved', () => {
    const untargeted = { ...allocation, plan: { ...allocation.plan, targetsEnabled: false } }
    render(<AppProvider value={context}><InvestmentPlanSection initialOverview={untargeted} /></AppProvider>)

    fireEvent.click(screen.getByRole('switch', { name: 'Use portfolio targets' }))
    expect(isEditing()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Save plan' }))

    expect(isEditing()).toBe(false)
  })
})
