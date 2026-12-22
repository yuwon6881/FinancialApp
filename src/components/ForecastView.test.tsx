import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CashFlowForecast, ForecastCycle, ForecastScenario } from '../types'
import { formatForecastRange, formatForecastSpan } from '../lib/forecastScenario'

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

/** The one row of the default forecast, and the dialog it opens. */
const cycleRow = () => screen.findByRole('button', { name: name => name.startsWith(formatForecastSpan('2026-11-28', '2026-12-27')) })
const openCycle = async () => {
  fireEvent.click(await cycleRow())
  return within(screen.getByRole('dialog', { name: formatForecastRange('2026-11-28', '2026-12-27') }))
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
      .toContain('without bills or loan instalments')
    const includedButton = screen.getByRole('button', { name: 'What’s included' })
    expect(includedButton).toHaveProperty('disabled', true)
    await waitFor(() => expect(includedButton).toHaveProperty('disabled', false))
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
  })

  it('supports calculator expressions in scenario and what-if amount inputs', async () => {
    renderView()
    await cycleRow()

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
  })

  it('adjusts one cycle, and lists every change in one place to remove or clear', async () => {
    renderView()
    await cycleRow()
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /Add what-if/ }))
    fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Tooth crown' } })
    fireEvent.change(screen.getByLabelText('Amount (MYR)'), { target: { value: '1800' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to forecast' }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(1))

    fireEvent.click((await openCycle()).getByRole('button', { name: 'Adjust this cycle' }))
    expect(await screen.findByRole('dialog', { name: 'Adjust this cycle' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Swap Direction/i }))
    fireEvent.change(screen.getByLabelText('Amount (MYR)'), { target: { value: '1000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add to forecast' }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(3))
    expect(lastScenario().items.slice(1)).toEqual([
      expect.objectContaining({ label: 'Move Essentials to Rewards', amount: -1000, bucket: 'Essentials', date: '2026-11-28' }),
      expect.objectContaining({ label: 'Move Essentials to Rewards', amount: 1000, bucket: 'Rewards', date: '2026-11-28' }),
    ])

    const changes = within(screen.getByRole('list', { name: 'What-if items' }))
    expect(changes.getByText(/Essentials → Rewards/)).toBeTruthy()
    fireEvent.click(changes.getByRole('button', { name: 'Remove Tooth crown' }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(lastScenario().items).toHaveLength(0))
    expect(screen.queryByRole('list', { name: 'What-if items' })).toBeNull()
  })

  it('skips a bill in the cycle sheet while the server response is pending', async () => {
    vi.useFakeTimers()
    try {
      renderView()
      await act(() => vi.advanceTimersByTimeAsync(0))
      fireEvent.click(within(screen.getByRole('list', { name: 'Forecast by cycle' })).getByRole('button'))
      fetchCashFlowForecast.mockImplementationOnce(() => new Promise(() => {}))

      fireEvent.click(screen.getByRole('button', { name: 'Skip Gym on 2026-12-05 in this forecast' }))
      expect(screen.getByText(/· Skipped/)).toBeTruthy()
      const include = screen.getByRole('button', { name: /Include again: Gym/ })
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(lastScenario().skippedBills).toEqual(['gym:2026-12-05'])
      const pendingSignal = fetchCashFlowForecast.mock.calls.at(-1)![1]

      fireEvent.click(include)
      expect(screen.queryByText(/· Skipped/)).toBeNull()
      await act(() => vi.advanceTimersByTimeAsync(0))
      expect(lastScenario().skippedBills).toEqual([])
      expect(pendingSignal?.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('lists a skipped bill with the other what-ifs, where it can be put back', async () => {
    const gym = { date: '2026-12-05', label: 'Gym', bucket: 'Essentials' as const, amount: -170, sourceId: 'gym:2026-12-05' }
    fetchCashFlowForecast.mockImplementation(async scenario => scenario.skippedBills.length > 0
      ? response({ skippedBills: [gym], forecast: { ...response().forecast, cycles: [cycle({ closing: buckets(1000), lines: [] })] } })
      : response())
    renderView()
    const sheet = await openCycle()
    fireEvent.click(sheet.getByRole('button', { name: /^Skip Gym/ }))
    const changes = within(await screen.findByRole('list', { name: 'What-if items', hidden: true }))
    fireEvent.click(changes.getByRole('button', { name: 'Include Gym on 2026-12-05 again', hidden: true }))
    await waitFor(() => expect(lastScenario().skippedBills).toEqual([]))
  })

  it('says when income or everyday spending is left out, and takes the reader to the field', async () => {
    Element.prototype.scrollIntoView = vi.fn()
    renderView()
    expect(await screen.findByText(/Income and everyday spending aren’t counted yet/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    expect(document.activeElement).toBe(screen.getByLabelText('Income per cycle'))
  })

  it('names only what is missing, and nothing once both are included', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle()], incomeKnown: false, everydaySpendingIncluded: true, stabilityTargetReachedOn: null },
    }))
    const { unmount } = renderView()
    expect(await screen.findByText(/Income isn’t counted yet/)).toBeTruthy()
    unmount()

    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: { cycles: [cycle()], incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null },
    }))
    renderView()
    await cycleRow()
    expect(screen.queryByRole('list', { name: 'Not counted yet' })).toBeNull()
  })

  it('leads with the first problem, then lets each balance be read on its own', async () => {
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
    expect(outlook.getByRole('heading', { name: /^Essentials goes below zero on .*2026$/ })).toBeTruthy()
    expect(outlook.getByRole('img').getAttribute('aria-label')).toMatch(/^Total goes from RM\s1,500\.00 today to RM\s1,200\.00/)

    const essentials = outlook.getByRole('button', { name: /^Essentials\s*Dips below zero on .*RM\s*700$/ })
    expect(essentials.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(essentials)
    expect(essentials.getAttribute('aria-pressed')).toBe('true')
    expect(outlook.getByRole('img').getAttribute('aria-label')).toMatch(/Its lowest is -RM\s200\.00/)
    expect(outlook.getByRole('button', { name: /^Growth\s*RM\s*380 not committed/ })).toBeTruthy()
    // The list of cycles names the dip too, so the total cannot hide it.
    expect((await cycleRow()).textContent).toContain('Essentials dips below zero')
  })

  it('shows a category that ends below zero under a healthy total, and in full in its sheet', async () => {
    fetchCashFlowForecast.mockResolvedValue(response({
      forecast: {
        cycles: [cycle({ closing: { Essentials: -800.4, Growth: 5000, Stability: 0, Rewards: 0 }, shortBuckets: ['Essentials'], stabilityOwed: 351.77 })],
        incomeKnown: true, everydaySpendingIncluded: false, stabilityTargetReachedOn: null,
      },
    }))
    renderView()

    expect((await cycleRow()).textContent).toMatch(/Essentials −RM\s*800/)
    const sheet = await openCycle()
    const essentials = sheet.getAllByRole('listitem').find(item => item.textContent?.startsWith('Essentials'))
    expect(essentials?.textContent).toMatch(/−RM\s*800\.40/)
    expect(sheet.getByText(/still to put back/).textContent).toMatch(/RM\s*351\.77/)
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
    fireEvent.click(await screen.findByRole('button', { name: /^Count RM\s5,500\.00$/ }))
    await waitFor(() => expect(lastScenario().items).toEqual([
      expect.objectContaining({ label: 'This cycle’s pay', amount: 5500, bucket: null, date: '2026-11-23' }),
    ]))
    expect(screen.queryByText(/pay isn’t recorded yet/)).toBeNull()
  })

  it('hides amounts and scenario inputs in sensitive mode', async () => {
    renderView(true)
    await screen.findByRole('list', { name: 'Forecast by cycle' })

    expect(screen.queryByLabelText('Income per cycle')).toBeNull()
    expect(screen.getByText(/Amounts are hidden/)).toBeTruthy()
    expect(screen.queryByText(/830/)).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/830|1,000/)
    expect(screen.queryByText(/below zero/)).toBeNull()
    expect(screen.queryByText('Gym')).toBeNull()
    // Nothing in a row opens, because the sheet behind it is all amounts.
    expect(within(screen.getByRole('list', { name: 'Forecast by cycle' })).queryByRole('button')).toBeNull()
  })

  it('shows a retry when the forecast cannot load', async () => {
    fetchCashFlowForecast.mockRejectedValueOnce(new Error('Service waking up'))
    renderView()

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await cycleRow()).toBeTruthy()
  })
})
