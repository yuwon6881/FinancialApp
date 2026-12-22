import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashFlowForecast, ForecastCycle, ForecastScenario } from '../types'

const fetchCashFlowForecast = vi.fn<(scenario: ForecastScenario, signal?: AbortSignal) => Promise<CashFlowForecast>>()
vi.mock('../lib/api/forecast', () => ({ fetchCashFlowForecast: (...args: Parameters<typeof fetchCashFlowForecast>) => fetchCashFlowForecast(...args) }))

import { ForecastView } from './ForecastView'
import { AppPrefsContext } from '../contexts/AppContext'

const buckets = (essentials: number) => ({ Essentials: essentials, Growth: 0, Stability: 0, Rewards: 0 })

function cycle(overrides: Partial<ForecastCycle> = {}): ForecastCycle {
  return {
    start: '2026-11-28',
    end: '2026-12-27',
    label: 'Dec 2026',
    isCurrent: false,
    opening: buckets(1000),
    moneyIn: buckets(0),
    moneyOut: buckets(170),
    closing: buckets(830),
    lines: [{ date: '2026-12-05', label: 'Gym', bucket: 'Essentials', amount: -170, kind: 'Bill', sourceId: 'gym:2026-12-05' }],
    shortBuckets: [],
    stabilityTargetReached: false,
    ...overrides,
  }
}

const response = (overrides: Partial<CashFlowForecast> = {}): CashFlowForecast => ({
  today: '2026-11-23',
  stabilityTarget: 10000,
  skippedBills: [],
  forecast: { cycles: [cycle()], incomeKnown: false, everydaySpendingIncluded: false, stabilityTargetReachedOn: null },
  ...overrides,
})

function renderView(hideSensitive = false) {
  return render(
    <AppPrefsContext.Provider value={{ currency: 'MYR', hideSensitive } as never}>
      <ForecastView account="test-account" />
    </AppPrefsContext.Provider>,
  )
}

const lastScenario = () => fetchCashFlowForecast.mock.calls.at(-1)![0]

describe('ForecastView', () => {
  beforeEach(() => {
    localStorage.clear()
    fetchCashFlowForecast.mockReset()
    fetchCashFlowForecast.mockResolvedValue(response())
  })

  it('says plainly that nothing here is saved, and explains what is assumed', async () => {
    renderView()

    expect(screen.getByRole('note').textContent).toContain('without changing your records')
    expect(screen.getByLabelText('Income per cycle').getAttribute('placeholder')).toBe('Optional')
    const spending = screen.getByLabelText('Everyday spending per cycle')
    expect(document.getElementById(spending.getAttribute('aria-describedby')!)?.textContent)
      .toContain('total Essentials spending for one budgeting cycle, excluding bills and loan instalments')
    const includedButton = await screen.findByRole('button', { name: 'What’s included' })
    expect(includedButton).toBeTruthy()
    expect(document.querySelector('details')).toBeNull()
    fireEvent.click(includedButton)
    const dialog = screen.getByRole('dialog', { name: 'What’s included' })
    const counted = within(dialog).getByRole('region', { name: 'Counted' })
    const notCounted = within(dialog).getByRole('region', { name: 'Not counted' })
    expect(within(counted).getByText(/Unpaid bills and loan instalments due before the end are included/)).toBeTruthy()
    // The target decides where the salary share goes, so it is something the forecast counts.
    expect(within(counted).getByText(/Stability’s target is/)).toBeTruthy()
    expect(within(notCounted).queryByText(/Stability’s target is/)).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close what’s included' }))
    expect(screen.queryByRole('dialog', { name: 'What’s included' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Dec 2026' })).toBeTruthy()
    expect(screen.queryByText(/runs short/)).toBeNull()
  })

  it('supports calculator expressions in scenario and what-if amount inputs', async () => {
    renderView()
    await screen.findByRole('heading', { name: 'Dec 2026' })

    const incomeInput = screen.getByLabelText('Income per cycle') as HTMLInputElement
    fireEvent.change(incomeInput, { target: { value: '4000+800' } })
    expect(screen.getByText('4800.00')).toBeTruthy()
    fireEvent.keyDown(incomeInput, { key: '=' })
    expect(incomeInput.value).toBe('4800.00')
    await waitFor(() => expect(lastScenario().incomePerCycle).toBe(4800))

    fireEvent.click(screen.getByRole('button', { name: /Add what-if/ }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Tooth crown' } })
    const amountInput = screen.getByLabelText('Amount (MYR)') as HTMLInputElement
    fireEvent.change(amountInput, { target: { value: '900*2' } })
    expect(screen.getByText('1800.00')).toBeTruthy()
    fireEvent.blur(amountInput)
    expect(amountInput.value).toBe('1800.00')
    fireEvent.click(screen.getByRole('button', { name: 'Add to forecast' }))

    await waitFor(() => expect(lastScenario().items).toHaveLength(1))
    expect(lastScenario().items[0]).toMatchObject({ label: 'Tooth crown', amount: -1800, bucket: 'Essentials' })
    expect(screen.getByRole('button', { name: /Reset what-ifs/ })).toHaveProperty('disabled', false)
  })

  it('swaps categories in adjust and resets adjustments separately from what-ifs', async () => {
    renderView()
    await screen.findByRole('heading', { name: 'Dec 2026' })

    fireEvent.click(screen.getByRole('button', { name: /Add what-if/ }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Tooth crown' } })
    fireEvent.change(screen.getByLabelText('Amount (MYR)'), { target: { value: '1800' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to forecast' }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(1))

    fireEvent.click(screen.getByRole('button', { name: 'Adjust Dec 2026' }))
    expect(await screen.findByRole('dialog', { name: 'Adjust Dec 2026' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Swap Direction/i }))
    fireEvent.change(screen.getByLabelText('Amount (MYR)'), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to forecast' }))

    await waitFor(() => expect(lastScenario().items).toHaveLength(3))
    expect(lastScenario().items.slice(1)).toEqual([
      expect.objectContaining({ label: 'Move Essentials to Rewards', amount: -1000, bucket: 'Essentials', origin: 'adjust' }),
      expect.objectContaining({ label: 'Move Essentials to Rewards', amount: 1000, bucket: 'Rewards', origin: 'adjust' }),
    ])
    expect(screen.getByText(/Essentials → Rewards/)).toBeTruthy()

    // Resetting what-ifs keeps cycle adjustments intact.
    fireEvent.click(screen.getByRole('button', { name: /Reset what-ifs/ }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(2))
    expect(screen.queryByText('Tooth crown')).toBeNull()
    expect(screen.getByText(/Essentials → Rewards/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Reset what-ifs/ })).toBeNull()

    // Reset adjustments clears the remaining cycle adjustment.
    fireEvent.click(screen.getByRole('button', { name: /Reset adjustments/ }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(0))
    expect(screen.queryByText(/Essentials → Rewards/)).toBeNull()
  })

  it('updates a bill toggle in the activity dialog while the server response is pending', async () => {
    vi.useFakeTimers()
    try {
      renderView()
      await act(() => vi.advanceTimersByTimeAsync(0))
      fireEvent.click(screen.getByRole('button', { name: /Activity · 1/ }))
      expect(screen.getByRole('dialog', { name: 'Cycle activity' })).toBeTruthy()
      fetchCashFlowForecast.mockImplementationOnce(() => new Promise(() => {}))

      fireEvent.click(screen.getByRole('button', { name: 'Skip Gym on 2026-12-05 in this forecast' }))
      expect(screen.getByText('1 skipped')).toBeTruthy()
      const include = screen.getByRole('button', { name: /Include again: Gym/ })
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(lastScenario().skippedBills).toEqual(['gym:2026-12-05'])
      const pendingSignal = fetchCashFlowForecast.mock.calls.at(-1)![1]

      fireEvent.click(include)
      expect(screen.queryByText('1 skipped')).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(lastScenario().skippedBills).toEqual([])
      expect(pendingSignal?.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('says when income or everyday spending is left out of the forecast', async () => {
    renderView()
    expect(await screen.findByText(/Income and everyday spending aren’t included/)).toBeTruthy()
  })

  it('names only what is missing, and nothing once both are included', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle()], incomeKnown: false, everydaySpendingIncluded: true, stabilityTargetReachedOn: null },
    }))
    const { unmount } = renderView()
    expect(await screen.findByText(/Income isn’t included/)).toBeTruthy()
    unmount()

    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle()], incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null },
    }))
    renderView()
    await screen.findByRole('heading', { name: 'Dec 2026' })
    expect(screen.queryByText(/isn’t included|aren’t included/)).toBeNull()
  })

  it('shows one income split as a single line and keeps same-name moves apart', async () => {
    const split = (bucket: 'Essentials' | 'Growth' | 'Stability' | 'Rewards', amount: number) => ({
      date: '2026-11-28', label: 'Income', bucket, amount, kind: 'Scenario' as const, sourceId: null, incomeGroup: 'income-1',
    })
    const move = (bucket: 'Essentials' | 'Rewards', amount: number) => ({
      date: '2026-11-28', label: 'Move', bucket, amount, kind: 'Scenario' as const, sourceId: null, incomeGroup: null,
    })
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: {
        cycles: [cycle({
          lines: [
            split('Essentials', 2400), split('Growth', 1200), split('Stability', 720), split('Rewards', 480),
            move('Rewards', -100), move('Essentials', 100), move('Rewards', -50), move('Essentials', 50),
          ],
        })],
        incomeKnown: true,
        everydaySpendingIncluded: false,
        stabilityTargetReachedOn: null,
      },
    }))
    renderView()

    fireEvent.click(await screen.findByRole('button', { name: /Activity · 5/ }))
    const dialog = screen.getByRole('dialog', { name: 'Cycle activity' })
    expect(within(dialog).getAllByText('Income')).toHaveLength(1)
    expect(within(dialog).getByText(/Split across buckets/)).toBeTruthy()
    expect(within(dialog).getAllByText('Move')).toHaveLength(4)
    expect(within(dialog).getAllByText(/· Essentials/)).toHaveLength(2)
  })

  it('marks a shortfall on the cycle card without summary prose', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle({ closing: buckets(-800), shortBuckets: ['Essentials'] })], incomeKnown: true, everydaySpendingIncluded: false, stabilityTargetReachedOn: null },
    }))
    renderView()

    expect(await screen.findByText('Ends the cycle below zero')).toBeTruthy()
    expect(screen.queryByText(/runs short/)).toBeNull()
    expect(screen.queryByRole('list', { name: 'Shortfalls' })).toBeNull()
  })

  it('marks Stability in the cycle that reaches its target', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle({ start: '2026-12-28', end: '2027-01-27', stabilityTargetReached: true })], incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: '2027-01-05' },
    }))
    renderView()

    expect(await screen.findByText('Reaches its target in this cycle')).toBeTruthy()
  })

  it('keeps marker meaning for screen readers but draws no icon once markers are switched off', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle({ closing: buckets(-800), shortBuckets: ['Essentials'] })], incomeKnown: true, everydaySpendingIncluded: false, stabilityTargetReachedOn: null },
    }))
    renderView()
    const label = await screen.findByText('Ends the cycle below zero')
    expect(label.parentElement?.querySelector('svg')).not.toBeNull()
    expect(label.parentElement?.className).not.toContain('sr-only')

    fireEvent.click(screen.getByRole('switch', { name: 'Show markers beside categories' }))
    expect(screen.getByRole('switch', { name: 'Show markers beside categories' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Ends the cycle below zero').parentElement?.className).toContain('sr-only')
    expect(localStorage.getItem('forecast_indicators:test-account')).toBe('false')
    localStorage.removeItem('forecast_indicators:test-account')
  })

  it('gives one verdict and lets each balance be read on its own', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: {
        cycles: [cycle({
          opening: { Essentials: 1000, Growth: 500, Stability: 0, Rewards: 0 },
          closing: { Essentials: 700, Growth: 500, Stability: 0, Rewards: 0 },
          lines: [
            { date: '2026-12-05', label: 'Rent', bucket: 'Essentials', amount: -1200, kind: 'Bill', sourceId: 'rent:2026-12-05' },
            { date: '2026-12-20', label: 'Refund', bucket: 'Essentials', amount: 900, kind: 'Scenario', sourceId: null },
          ],
          shortBuckets: ['Essentials'],
          committed: { Essentials: 0, Growth: 120, Stability: 0, Rewards: 0 },
        })],
        incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null,
      },
    }))
    renderView()

    const outlook = within(await screen.findByRole('region', { name: 'Outlook' }))
    expect(outlook.getByText(/Essentials goes below zero on/).textContent).toMatch(/2026/)
    expect(outlook.getByRole('img').getAttribute('aria-label')).toMatch(/^Total goes from RM\s1,500\.00 today to RM\s1,200\.00/)
    fireEvent.click(outlook.getByRole('tab', { name: 'Essentials, goes below zero' }))
    expect(outlook.getByRole('img').getAttribute('aria-label')).toMatch(/Its lowest is -RM\s200\.00/)
    fireEvent.click(outlook.getByRole('tab', { name: 'Growth' }))
    expect(outlook.getByText('Balance')).toBeTruthy()
    expect(outlook.getAllByText('After commitments')).toHaveLength(2)
  })

  it('offers figures from the records only as suggestions, and counts late pay with one tap', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      incomeThisCycle: 5500,
      forecast: { cycles: [cycle({ start: '2026-11-23', end: '2026-11-27', isCurrent: true })], incomeKnown: false, everydaySpendingIncluded: false, stabilityTargetReachedOn: null },
    }))
    const { unmount } = renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Income per cycle: use this cycle' }))
    expect((screen.getByLabelText('Income per cycle') as HTMLInputElement).value).toBe('5500.00')
    await waitFor(() => expect(lastScenario().incomePerCycle).toBe(5500))
    expect(screen.queryByText(/pay isn’t recorded yet/)).toBeNull()
    unmount()

    fetchCashFlowForecast.mockResolvedValue(response({
      incomeThisCycle: 0,
      forecast: { cycles: [cycle({ start: '2026-11-23', end: '2026-11-27', isCurrent: true })], incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null },
    }))
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: /^Count RM\s5,500\.00 this cycle$/ }))
    await waitFor(() => expect(lastScenario().items).toEqual([
      expect.objectContaining({ label: 'This cycle’s pay', amount: 5500, bucket: null, date: '2026-11-23' }),
    ]))
    expect(screen.queryByText(/pay isn’t recorded yet/)).toBeNull()
  })

  it('hides amounts and scenario inputs in sensitive mode', async () => {
    renderView(true)
    await screen.findByRole('heading', { name: 'Dec 2026' })

    expect(screen.queryByLabelText('Income per cycle')).toBeNull()
    expect(screen.getByText(/Amounts are hidden/)).toBeTruthy()
    expect(screen.queryByText(/830/)).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/830|1,000/)
    expect(screen.queryByText(/below zero/)).toBeNull()
    expect(screen.queryByText('Gym')).toBeNull()
    expect(screen.queryByRole('button', { name: /Activity ·/ })).toBeNull()
    expect(screen.queryByText(/runs short/)).toBeNull()
  })

  it('shows a retry when the forecast cannot load', async () => {
    fetchCashFlowForecast.mockRejectedValueOnce(new Error('Service waking up'))
    renderView()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'Dec 2026' })).toBeTruthy()
  })
})
