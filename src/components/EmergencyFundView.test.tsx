import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { stabilityRecoveryFixture, stabilityWithdrawalFixture } from '../test/fixtures/stabilityRecovery'
import { EmergencyFundView } from './EmergencyFundView'

const owing = stabilityRecoveryFixture({
  isActive: true,
  markedTotal: 900,
  currentBalance: 9100,
  outstandingShortfall: 780,
  cycleKey: '2026-07',
  paymentThisCycle: 300,
  putBackThisCycle: 120,
  dueThisCycle: 180,
  paymentNextCycle: 300,
  status: 'due',
  estimatedCyclesLeft: 3,
  estimatedClearCycleKey: '2026-09',
  recoveryFromDate: '2026-06-10',
  withdrawals: [stabilityWithdrawalFixture({ remainingAmount: 780 })],
})

/** Amounts render in their own spans, so match a paragraph by its whole text. */
const paragraph = (pattern: RegExp) => (_content: string, element: Element | null) =>
  element?.tagName === 'P' && pattern.test(element.textContent ?? '')

const renderView = (overrides: Partial<Parameters<typeof EmergencyFundView>[0]> = {}) => render(
  <EmergencyFundView
    recovery={owing}
    stabilityAlloc={0.15}
    overflowRedirect="Split: Growth 50%, Rewards 50%"
    currency="USD"
    hideSensitive={false}
    isLoading={false}
    {...overrides}
  />,
)

describe('EmergencyFundView', () => {
  it('lays out one amount owed, one payment per cycle and when it clears', () => {
    renderView()

    const iou = screen.getByRole('region', { name: 'Putting money back' })
    expect(within(iou).getByText('Payment due')).toBeTruthy()
    expect(within(iou).getByText('$780.00')).toBeTruthy()
    expect(within(iou).getByText('Clear by Sep 2026, about 3 cycles at this pace')).toBeTruthy()
    expect(within(iou).getByText(paragraph(/^\$120\.00 of \$300\.00 put back$|This cycle\$120\.00 of \$300\.00 put back/))).toBeTruthy()
    expect(within(iou).getByText(paragraph(/\$180\.00 still due this cycle/))).toBeTruthy()
    expect(within(iou).getByText(/including your 15% salary share/)).toBeTruthy()
    expect(within(iou).getByRole('progressbar', { name: "40% of this cycle's payment put back" })).toBeTruthy()
  })

  it('runs the payments down to nothing, starting with what is due now', () => {
    renderView()
    const rows = within(screen.getByRole('table', { name: 'Payments ahead' })).getAllByRole('row').slice(1)
    expect(rows.map(row => row.textContent)).toEqual([
      'Jul 2026Still due now$180.00$600.00',
      'Aug 2026$300.00$300.00',
      'Sep 2026$300.00Paid off',
    ])
  })

  it('folds a long plan and opens it on request', () => {
    renderView({
      recovery: {
        ...owing, currentBalance: 8800, outstandingShortfall: 1200, putBackThisCycle: 0, paymentThisCycle: 100, dueThisCycle: 100,
        withdrawals: [stabilityWithdrawalFixture({ originalAmount: 1200, remainingAtStart: 1200, remainingAmount: 1200, repaymentCycles: 12, share: 100 })],
      },
    })
    const table = within(screen.getByRole('table', { name: 'Payments ahead' }))
    expect(table.getAllByRole('row')).toHaveLength(6)
    fireEvent.click(screen.getByRole('button', { name: 'Show all 12' }))
    expect(table.getAllByRole('row')).toHaveLength(13)
    expect(screen.getByRole('button', { name: 'Show fewer' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('says when filling the fund ends the plan early', () => {
    renderView({ recovery: { ...owing, target: 9600 } })
    expect(screen.getByText(paragraph(/The fund is full after \$500\.00 more, which clears the rest/))).toBeTruthy()
    const rows = within(screen.getByRole('table', { name: 'Payments ahead' })).getAllByRole('row').slice(1)
    expect(rows.map(row => row.textContent)).toEqual([
      'Jul 2026Still due now$180.00$600.00',
      'Aug 2026$300.00$300.00',
      'Sep 2026$20.00Fund full',
    ])
  })

  it('never rounds the fund up to its target', () => {
    renderView({ recovery: { ...owing, target: 10_000, currentBalance: 9999 } })
    expect(screen.getByRole('img', { name: '99% of target' })).toBeTruthy()
  })

  it('lists each withdrawal with what is back and its share per cycle', () => {
    const onOpenTransaction = vi.fn()
    renderView({ onOpenTransaction })

    const list = screen.getByRole('list', { name: 'Withdrawals being put back' })
    expect(within(list).getByText('Car repair')).toBeTruthy()
    expect(within(list).getByText(paragraph(/\$300\.00 per cycle over 3 cycles/))).toBeTruthy()
    expect(within(list).getByText(/back by Sep 2026/)).toBeTruthy()
    fireEvent.click(within(list).getByRole('button', { name: 'Open Car repair in Activity' }))
    expect(onOpenTransaction).toHaveBeenCalledWith(owing.withdrawals[0])
  })

  it('says how two withdrawals share what goes in, and says nothing about it for one', () => {
    const order = /Anything extra goes to the oldest first/
    const { unmount } = renderView()
    expect(screen.queryByText(order)).toBeNull()
    unmount()

    renderView({ recovery: { ...owing, withdrawals: [
      stabilityWithdrawalFixture({ transactionId: 'first', remainingAmount: 300 }),
      stabilityWithdrawalFixture({ transactionId: 'second', remainingAmount: 480 }),
    ] } })
    expect(screen.getByText(order)).toBeTruthy()
  })

  it('leaves a withdrawal paid back this cycle off the list', () => {
    renderView({
      recovery: {
        ...owing,
        withdrawals: [
          stabilityWithdrawalFixture({ transactionId: 'paid', description: 'Mom', originalAmount: 100, remainingAtStart: 100, remainingAmount: 0 }),
          ...owing.withdrawals,
        ],
      },
    })

    const list = screen.getByRole('list', { name: 'Withdrawals being put back' })
    expect(within(list).queryByText('Mom')).toBeNull()
    expect(within(list).getByText('Car repair')).toBeTruthy()
  })

  it('shows no withdrawals once every one is paid back', () => {
    renderView({
      recovery: {
        ...owing,
        outstandingShortfall: 0,
        withdrawals: [stabilityWithdrawalFixture({ remainingAtStart: 100, remainingAmount: 0 })],
      },
    })

    expect(screen.queryByRole('region', { name: 'Withdrawals' })).toBeNull()
  })

  it('puts back what is still due this cycle', () => {
    const onPutBack = vi.fn()
    renderView({ onPutBack })

    fireEvent.click(screen.getByRole('button', { name: /Put back now/ }))
    expect(onPutBack).toHaveBeenCalledWith(180)
  })

  it('never offers to put back more than fills the fund', () => {
    const onPutBack = vi.fn()
    renderView({ onPutBack, recovery: { ...owing, currentBalance: owing.target - 50 } })

    fireEvent.click(screen.getByRole('button', { name: 'Put back now' }))
    expect(onPutBack).toHaveBeenCalledWith(50)
  })

  it('says when the first payment is next cycle', () => {
    renderView({
      recovery: { ...owing, status: 'deferred', isDeferred: true, paymentThisCycle: 0, dueThisCycle: 0, putBackThisCycle: 0 },
    })

    expect(screen.getByText('Starts next cycle')).toBeTruthy()
    expect(screen.getByText('First payment, Aug 2026')).toBeTruthy()
    expect(screen.getByText(/first payment is next cycle/)).toBeTruthy()
  })

  it('names where the share goes once the fund is full', () => {
    renderView()
    expect(screen.getByText(/goes to Growth and Rewards, and anything still owed is cleared/)).toBeTruthy()
  })

  it('explains a plan the target cleared, with nothing owed', () => {
    renderView({ recovery: stabilityRecoveryFixture({ clearedAtTargetThisCycle: 250 }) })
    expect(screen.getByText(paragraph(/reached its target this cycle, so the \$250\.00 left to put back was cleared/))).toBeTruthy()
  })

  it('hides every amount and keeps progress values away from screen readers when masked', () => {
    renderView({ hideSensitive: true })

    expect(screen.queryByText('$780.00')).toBeNull()
    expect(screen.queryByText(/\$\d/)).toBeNull()
    for (const meter of screen.getAllByRole('img')) expect(meter.getAttribute('aria-label')).not.toMatch(/\d/)
    for (const bar of screen.getAllByRole('progressbar')) {
      expect(bar.getAttribute('aria-valuenow')).toBeNull()
      expect(bar.getAttribute('aria-label')).not.toMatch(/\d/)
    }
  })

  it('shows the page skeleton while the cycle loads', () => {
    renderView({ isLoading: true })
    expect(screen.getByTestId('emergency-fund-skeleton')).toBeTruthy()
  })
})
