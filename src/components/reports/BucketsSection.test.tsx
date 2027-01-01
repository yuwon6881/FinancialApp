import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { BucketsSection, type BucketsSectionProps } from './BucketsSection'
import type { CategorySummary } from '../../types'

const mockCategories: CategorySummary[] = [
  {
    name: 'Essentials',
    allocation: 0.5,
    target: 1896,
    incomeAllocated: 1896,
    budget: 7.93,
    spent: 1539.51,
    netChange: 364.42,
    remaining: 372.35,
    accounts: [
      { id: 'acc-1', name: 'Maybank', remaining: 200, isArchived: false },
      { id: 'acc-2', name: 'Cash Wallet', remaining: 172.35, isArchived: false },
    ],
  },
  {
    name: 'Growth',
    allocation: 0.25,
    target: 948,
    incomeAllocated: 948,
    budget: 2143.50,
    spent: 0,
    netChange: 800,
    remaining: 2943.50,
    accounts: [],
  },
]

const rewardsCategory: CategorySummary = {
  name: 'Rewards', allocation: 0.1, target: 100, incomeAllocated: 100,
  budget: 100, spent: 0, netChange: 100, remaining: 200, accounts: [],
}

const stabilityCategory: CategorySummary = {
  name: 'Stability', allocation: 0.15, target: 500, incomeAllocated: 500,
  budget: 500, spent: 0, netChange: 500, remaining: 1000, accounts: [],
}

const format = (value: number) => `RM ${value.toFixed(2)}`

function renderBuckets(overrides: Partial<BucketsSectionProps> = {}) {
  return render(
    <BucketsSection
      categories={mockCategories}
      isCurrentCycle
      cycleLabel="Aug 1st ~ Aug 31st"
      pendingDeductionsByCategory={{}}
      currency="MYR"
      amountsMasked={false}
      formatCurrency={format}
      formatSensitive={format}
      growthMetric={{ target: 948, currentPct: 0.844, pending: 0, safePct: 0.844, atRiskPct: 0 }}
      essentialsMetric={{ totalAvailable: 1903.93, currentPct: 0.196, pending: 0, projectedPct: 0.196, atRiskPct: 0 }}
      stabilityMetric={{ hasTarget: true, currentPct: 0.5, pending: 0, projectedPct: 0.5, atRiskPct: 0 }}
      targetStabilityFund={10000}
      {...overrides}
    />,
  )
}

describe('BucketsSection', () => {
  it('shows current Rewards commitments and free money using the shared pool rules', () => {
    renderBuckets({
      categories: [rewardsCategory],
      pendingDeductionsByCategory: { Rewards: 30 },
      savingsGoals: [{
        id: 1, name: 'Trip', targetAmount: 300, earmarkedAmount: 50,
        fundingBucket: 'Rewards', targetDate: '2026-12-01', priority: 'Medium',
        status: 'active', isRecurring: false, recurrenceMonths: 12,
        cycleFundedAmount: 0, createdAt: '2026-09-01T00:00:00Z',
      }],
    })

    expect(screen.getByText('Reserved for bills and goals')).toBeTruthy()
    expect(screen.getByText('RM 80.00')).toBeTruthy()
    expect(screen.getByText('Free to spend')).toBeTruthy()
    expect(screen.getByText('RM 120.00')).toBeTruthy()
    expect(screen.queryByText('Projected')).toBeNull()
  })

  it('shows what commitments hold in a bucket other than Rewards', () => {
    renderBuckets({
      categories: [mockCategories[0]],
      pendingDeductionsByCategory: { Essentials: 30 },
      savingsGoals: [{
        id: 2, name: 'Car service', targetAmount: 400, earmarkedAmount: 100,
        fundingBucket: 'Essentials', targetDate: '2026-12-01', priority: 'Medium',
        status: 'active', isRecurring: false, recurrenceMonths: 12,
        cycleFundedAmount: 0, createdAt: '2026-09-01T00:00:00Z',
      }],
    })

    expect(screen.getByText('Held for commitments')).toBeTruthy()
    expect(screen.getByText('Free after bills and commitments')).toBeTruthy()
    // 372.35 balance, less 30 pending and 100 held.
    expect(screen.getByText('RM 242.35')).toBeTruthy()
  })

  it('does not apply today’s commitments outside Rewards to a historical cycle', () => {
    renderBuckets({
      categories: [mockCategories[0]],
      isCurrentCycle: false,
      savingsGoals: [{
        id: 2, name: 'Car service', targetAmount: 400, earmarkedAmount: 100,
        fundingBucket: 'Essentials', targetDate: '2026-12-01', priority: 'Medium',
        status: 'active', isRecurring: false, recurrenceMonths: 12,
        cycleFundedAmount: 0, createdAt: '2026-09-01T00:00:00Z',
      }],
    })

    expect(screen.queryByText('Held for commitments')).toBeNull()
  })

  it('does not apply today’s Rewards commitments to a historical cycle', () => {
    renderBuckets({
      categories: [rewardsCategory],
      isCurrentCycle: false,
      pendingDeductionsByCategory: { Rewards: 30 },
    })
    expect(screen.queryByText('Reserved for bills and goals')).toBeNull()
    expect(screen.queryByText('Free to spend')).toBeNull()
    expect(screen.getByText('Pending')).toBeTruthy()
    expect(screen.getByText('Projected')).toBeTruthy()
    expect(screen.getByText('RM 170.00')).toBeTruthy()
  })

  it('keeps every carryover figure and the plan measure on each bucket', () => {
    renderBuckets()
    const essentials = within(screen.getByTestId('bucket-essentials'))
    expect(essentials.getByText('Income added')).toBeTruthy()
    expect(essentials.getByText('Carried over')).toBeTruthy()
    expect(essentials.getByText('RM 7.93')).toBeTruthy()
    // The rows read as a sum: carried over + income - spent + moves = the balance now.
    expect(essentials.getByText('+RM 1896.00').className).toContain('text-emerald-600')
    expect(essentials.getByText('−RM 1539.51').className).toContain('text-foreground')
    expect(essentials.getByText('Moves and adjustments')).toBeTruthy()
    expect(essentials.getByText('+RM 7.93').className).toContain('text-muted-foreground')
    expect(essentials.getByText('Balance now')).toBeTruthy()
    expect(essentials.getAllByText('RM 372.35').length).toBeGreaterThan(0)
    expect(essentials.queryByText('Net change')).toBeNull()
    expect(essentials.queryByText('Available budget')).toBeNull()
    expect(essentials.getByText('19.6%')).toBeTruthy()

    const growth = within(screen.getByTestId('bucket-growth'))
    expect(growth.getByText('Plan target · 25% of income')).toBeTruthy()
    expect(growth.getByText('84.4%')).toBeTruthy()
  })

  it('names what moved a bucket when the cycle’s entries are at hand', () => {
    renderBuckets({
      categories: [{ ...stabilityCategory, spent: 200, netChange: -1700, remaining: -1200 }],
      cycleTransactions: [
        { id: 'move', date: '2026-08-02', description: 'To Essentials', category: 'Transfer', ledgerCategory: 'Transfer:Stability->Essentials', amount: 2000 },
      ],
      stabilityRecovery: { putBackThisCycle: 50, outstandingShortfall: 2150 } as BucketsSectionProps['stabilityRecovery'],
    })
    const stability = within(screen.getByTestId('bucket-stability'))
    expect(stability.getByText('Moved to other buckets').nextElementSibling?.textContent).toBe('−RM 2000.00')
    expect(stability.queryByText('Moves and adjustments')).toBeNull()
    expect(stability.getByText('Put back this cycle').nextElementSibling?.textContent).toBe('+RM 50.00')
    expect(stability.getByText('Still to put back').nextElementSibling?.textContent).toBe('RM 2150.00')
  })

  it('says how much is missing when a bucket holds less than it promised', () => {
    renderBuckets({
      categories: [mockCategories[0]],
      pendingDeductionsByCategory: { Essentials: 300 },
      savingsGoals: [{
        id: 2, name: 'Car service', targetAmount: 400, earmarkedAmount: 100,
        fundingBucket: 'Essentials', targetDate: '2026-12-01', priority: 'Medium',
        status: 'active', isRecurring: false, recurrenceMonths: 12,
        cycleFundedAmount: 0, createdAt: '2026-09-01T00:00:00Z',
      }],
    })
    expect(screen.queryByText('Free after bills and commitments')).toBeNull()
    const short = screen.getByText('Short for bills and commitments').nextElementSibling
    expect(short?.textContent).toBe('RM 27.65')
    expect(short?.className).toContain('text-red-600')
  })

  it('labels the Growth target with the share its cycle was planned with, not today\'s', () => {
    renderBuckets({
      categories: mockCategories.map(category => category.name === 'Growth' ? { ...category, allocation: 0.275 } : category),
    })
    expect(within(screen.getByTestId('bucket-growth')).getByText('Plan target · 28% of income')).toBeTruthy()
  })

  it('explains a bucket that went below zero without a meaningless 0% meter', () => {
    renderBuckets({
      categories: [{
        name: 'Essentials', allocation: 0.5, target: 2070.62, incomeAllocated: 2070.62,
        budget: -1401.37, spent: 950.26, netChange: 1120.36, remaining: -281.01, accounts: [],
      }],
      pendingDeductionsByCategory: { Essentials: 1444.13 },
      essentialsMetric: { totalAvailable: 669.25, currentPct: 0, pending: 1444.13, projectedPct: 0, atRiskPct: 0 },
    })
    const essentials = within(screen.getByTestId('bucket-essentials'))
    expect(essentials.getByText('RM -1401.37')).toBeTruthy()
    expect(essentials.getByText('+RM 2070.62')).toBeTruthy()
    expect(essentials.getByText('−RM 950.26')).toBeTruthy()
    // Income less spending accounts for the whole change, so there is no moves row.
    expect(essentials.queryByText('Moves and adjustments')).toBeNull()
    expect(essentials.getAllByText('RM -281.01').length).toBeGreaterThan(0)
    expect(essentials.getByText('RM -1725.14')).toBeTruthy()
    expect(essentials.queryByText('Remaining')).toBeNull()
    expect(essentials.queryByText('0.0%')).toBeNull()
    expect(essentials.getByText('Below zero, so nothing is left to spend this cycle.')).toBeTruthy()
  })

  it('projects pending bills onto the plan measure', () => {
    renderBuckets({
      pendingDeductionsByCategory: { Essentials: 100 },
      essentialsMetric: { totalAvailable: 1903.93, currentPct: 0.196, pending: 100, projectedPct: 0.143, atRiskPct: 0.053 },
    })
    const essentials = within(screen.getByTestId('bucket-essentials'))
    expect(essentials.getByText('→ 14.3%')).toBeTruthy()
    expect(essentials.getByText('−RM 100.00')).toBeTruthy()
    expect(essentials.getByText('RM 272.35')).toBeTruthy()
  })

  it('opens a row’s detail in place, at every width', () => {
    renderBuckets()
    const toggle = screen.getByRole('button', { name: 'Essentials details' })
    const details = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(details.hasAttribute('inert')).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(details.hasAttribute('inert')).toBe(false)
    // One layout for every width: no container query may open the detail or hide the toggle.
    fireEvent.click(toggle)
    expect(details.className).not.toMatch(/@\w+:(grid|flex|block)(?!-)/)
    expect(toggle.className).not.toMatch(/@\w+:hidden/)
  })

  it('links each bucket to its ledger and Growth to its investments', () => {
    const onNavigateToLedger = vi.fn()
    const onNavigate = vi.fn()
    renderBuckets({ onNavigateToLedger, onNavigate })
    fireEvent.click(screen.getByRole('button', { name: 'View Essentials activity in Ledger' }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ category: 'Essentials', showAllCycles: false })
    fireEvent.click(screen.getByRole('button', { name: 'View Growth activity in Ledger' }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ category: 'Growth', showAllCycles: true })
    fireEvent.click(screen.getByRole('button', { name: /Growth Investments/ }))
    expect(onNavigate).toHaveBeenCalledWith('investments')
  })

  it('describes a part-filled Stability fund as progress, not as a limit already reached', () => {
    renderBuckets({ categories: [stabilityCategory] })

    const stability = within(screen.getByTestId('bucket-stability'))
    expect(stability.getByText('Progress to target')).toBeTruthy()
    expect(stability.queryByText(/reached/)).toBeNull()
  })

  // The reported case: the salary share filled the fund, then money left it later in the cycle.
  it('marks a bucket as down when it ends lower than it started, whatever income it received', () => {
    renderBuckets({
      categories: [{
        name: 'Stability', allocation: 0.15, target: 600, incomeAllocated: 600,
        budget: 9400, spent: 0, netChange: -1400, remaining: 8000, accounts: [],
      }],
    })
    const change = screen.getByTestId('bucket-change-stability')
    expect(change.textContent).toBe('Change this cycle −RM1,400.00')
    expect(change.innerHTML).not.toContain('emerald')
    expect(within(screen.getByTestId('bucket-stability')).getByText('−RM 2000.00')).toBeTruthy()
  })

  it('marks a bucket as up in green, and says when nothing changed', () => {
    renderBuckets({ categories: [mockCategories[1], { ...rewardsCategory, netChange: 0 }] })
    const growth = screen.getByTestId('bucket-change-growth')
    expect(growth.textContent).toBe('Change this cycle +RM800.00')
    expect(growth.innerHTML).toContain('emerald')
    expect(screen.getByTestId('bucket-change-rewards').textContent).toBe('Change this cycle No change')
  })

  it('masks the rolling balances while amounts are hidden', () => {
    const { container } = renderBuckets({ amountsMasked: true })
    expect(screen.getByTestId('bucket-change-essentials').textContent).not.toMatch(/[+−]|364/)
    expect(container.textContent).not.toContain('372.35')
    expect(container.textContent).not.toContain('1896.00')
  })

  it('renders categories and opens the account breakdown sheet on click', () => {
    const onNavigateToAccounts = vi.fn()
    renderBuckets({ onNavigateToAccounts })

    expect(screen.getByRole('heading', { name: 'Buckets' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'View account breakdown for Essentials' })).toBeTruthy()
    expect(screen.queryByTitle('Adjust balance')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'View account breakdown for Essentials' }))

    expect(screen.getByText('Essentials Account Balances')).toBeTruthy()
    expect(screen.getByText('Maybank')).toBeTruthy()
    expect(screen.getByText('Cash Wallet')).toBeTruthy()
    expect(screen.getByText('Total accounts balance')).toBeTruthy()
    expect(screen.getByText('Current balance')).toBeTruthy()
    expect(screen.queryByText(/Account editing and corrections use today/)).toBeNull()

    fireEvent.click(screen.getAllByRole('button', { name: /Edit Maybank in Settings/i })[0])
    expect(onNavigateToAccounts).toHaveBeenCalledWith('acc-1')

    fireEvent.click(screen.getByRole('button', { name: 'View account breakdown for Essentials' }))
    fireEvent.click(screen.getByRole('button', { name: /Manage Essentials in Settings/i }))
    expect(onNavigateToAccounts).toHaveBeenCalledWith('Essentials')
  })

  it('labels past-cycle account figures as closing balances and explains where corrections post', () => {
    renderBuckets({ isCurrentCycle: false, cycleLabel: 'Mar 1st ~ Mar 31st' })

    fireEvent.click(screen.getByRole('button', { name: 'View account breakdown for Essentials' }))

    expect(screen.getByText('Balance at close')).toBeTruthy()
    expect(screen.getByText('Total balance at close')).toBeTruthy()
    expect(screen.getByText(/Mar 1st ~ Mar 31st/)).toBeTruthy()
    expect(screen.getByText(/Account editing and corrections use today/)).toBeTruthy()
  })
})
