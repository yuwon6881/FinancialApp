import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, WishlistItem } from '../../types'
import type { GoalPace, GoalPoolSummary } from '../../lib/savingsGoals'
import { RewardsPoolBar } from './RewardsPoolBar'
import { RewardCard } from './RewardCard'
import { SavingsGoalCard } from './SavingsGoalCard'

// The cycle share is the number a user acts on ("do I owe anything right now?"), so it is asserted
// as a labelled meter rather than trusted to a caption that is easy to lose in a redesign.
//
// The pool's breakdown lives behind a "Breakdown" tail, closed by default at phone widths. Tests that
// assert it open it first; tests that assert the visible summary deliberately do not.

// Wide screens show the pool's tail open with no toggle at all, so there is nothing to press there.
const openDetails = (index = 0) => {
  const toggle = screen.queryAllByText('Breakdown')[index]
  if (toggle) fireEvent.click(toggle)
}

/**
 * Matches only what a user can actually read right now.
 *
 * jsdom applies no default stylesheet, so the children of a *closed* native <details> are still in
 * the document and still found by a plain text query. Filtering them out is the only way to assert
 * what the collapsed card shows.
 */
const visible = (matcher: Parameters<typeof screen.queryAllByText>[0]) =>
  screen.queryAllByText(matcher).filter(node => {
    const details = node.closest('details')
    // The pool's detail tail stays mounted and is hidden with the `hidden` attribute.
    return (details === null || details.open) && node.closest('[hidden]') === null
  })

const goal: SavingsGoal = {
  id: 7,
  name: 'Car Maintenance',
  fundingBucket: 'Rewards',
  targetAmount: 350,
  earmarkedAmount: 175,
  targetDate: '2026-09-15',
  priority: 'Medium',
  status: 'active',
  isRecurring: true,
  recurrenceMonths: 3,
  cycleFundedAmount: 175,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const pace = (over: Partial<GoalPace> = {}): GoalPace => ({
  goalId: 7,
  remaining: 175,
  cyclesRemaining: 2,
  requiredPerCycle: 175,
  fundedThisCycle: 175,
  outstandingThisCycle: 0,
  isOverdue: false,
  isFunded: false,
  ...over,
})

// A second commitment, because the pool's own cycle panel is what *summing* looks like: with one
// goal every figure in it already appears verbatim on that goal's card, so the panel is suppressed
// and there would be nothing to assert against.
const secondGoal: SavingsGoal = { ...goal, id: 8, name: 'Laptop' }

// jsdom has no matchMedia, so useIsMobile reports desktop and the tails start open. Forcing the
// mobile branch is what makes "collapsed by default" assertable at all.
const asMobile = () => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

const summary = (over: Partial<GoalPoolSummary> = {}): GoalPoolSummary => ({
  fundingBucket: 'Rewards',
  balance: 550.4,
  totalEarmarked: 175,
  unassigned: 375.4,
  requiredPerCycleTotal: 175,
  fundedThisCycleTotal: 175,
  outstandingThisCycleTotal: 0,
  paceShortfall: 0,
  hasUnfinishedGoals: true,
  activeGoals: [goal, secondGoal],
  paces: new Map([[7, pace()], [8, pace({ goalId: 8 })]]),
  currentCycleKey: '2026-08',
  ...over,
})

const money = (value: number) => `RM ${value.toFixed(2)}`

const reward: WishlistItem = {
  id: 11,
  name: 'Noise-cancelling headphones',
  price: 250,
  priority: 'Medium',
  isPurchased: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  isActive: false,
}

function renderBar(over: Partial<GoalPoolSummary> = {}) {
  return render(
    <RewardsPoolBar
      summary={summary(over)}
      expectedInflow={379.2}
      formatSensitive={money}
      hideSensitive={false}
      isOffline={false}
      onFundCycle={() => undefined}
    />,
  )
}

function renderRewardsBar(over: Partial<GoalPoolSummary> = {}) {
  return render(
    <RewardsPoolBar
      summary={summary(over)}
      activeView="rewards"
      expectedInflow={379.2}
      formatSensitive={money}
      hideSensitive={false}
      isOffline={false}
      onFundCycle={() => undefined}
    />,
  )
}

function renderCard(
  over: Partial<GoalPace> = {},
  handlers: { onComplete?: (id: number) => void; onAddInterest?: (goal: SavingsGoal) => void } = {},
  options: { goal?: Partial<SavingsGoal>; hideSensitive?: boolean } = {},
) {
  const p = pace(over)
  render(
    <SavingsGoalCard
      goal={{ ...goal, ...(options.goal ?? {}) }}
      pace={p}
      status={p.isFunded ? 'funded' : p.outstandingThisCycle > 0 ? 'needsFunding' : 'onPace'}
      formatSensitive={money}
      hideSensitive={options.hideSensitive ?? false}
      isSyncing={false}
      isDeleting={false}
      onEdit={() => undefined}
      onDelete={() => undefined}
      onComplete={handlers.onComplete ?? (() => undefined)}
      onTopUp={() => undefined}
      onRelease={() => undefined}
      onAddInterest={handlers.onAddInterest}
    />,
  )
}

function renderRewardCard(freeAfterGoalPace = 100, claimableBalance = 100) {
  render(
    <RewardCard
      item={reward}
      isFocused={false}
      claimableBalance={claimableBalance}
      freeAfterGoalPace={freeAfterGoalPace}
      formatSensitive={money}
      hideSensitive={false}
      isSyncing={false}
      isDeleting={false}
      onClaim={() => undefined}
      onFocus={() => undefined}
      onEdit={() => undefined}
      onDelete={() => undefined}
    />,
  )
}

describe('RewardsPoolBar cycle share', () => {
  it('splits the rewards bar into its claims, leading with free money, and marks what this cycle still owes', () => {
    const { container, unmount } = renderRewardsBar()
    const segments = [...container.querySelectorAll<HTMLElement>('[data-pool-segment]')]
    expect(segments.map(segment => segment.dataset.poolSegment)).toEqual(['free', 'committed'])
    expect(segments[0].style.backgroundColor).not.toBe(segments[1].style.backgroundColor)
    unmount()

    const owing = renderRewardsBar({ fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105 })
    expect([...owing.container.querySelectorAll<HTMLElement>('[data-pool-segment]')].map(segment => segment.dataset.poolSegment))
      .toEqual(['free', 'due', 'committed'])
  })

  // The commitments view leads with the cycle: what is still to set aside, over a bar of what has
  // gone in against what the cycle needs, so the number a user acts on is never behind a toggle.
  it('shows funded against required, and its share, once the cycle is paced', () => {
    asMobile()
    renderBar()
    expect(visible('Funded this cycle')).toHaveLength(1)
    expect(visible((_, element) => element?.tagName === 'SPAN'
      && /^RM 175\.00 of RM 175\.00 set aside$/.test(element.textContent ?? ''))).toHaveLength(1)
    expect(visible('100%')).toHaveLength(1)
    expect(screen.getByRole('progressbar', { name: /100% of this cycle set aside/ })).toBeTruthy()
  })

  it('leads with what is still owed and the share reached when the cycle is short', () => {
    asMobile()
    renderBar({ fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105 })
    expect(visible(money(105))).not.toHaveLength(0)
    expect(visible('still to set aside')).toHaveLength(1)
    expect(visible((_, element) => element?.tagName === 'SPAN'
      && /^RM 70\.00 of RM 175\.00 set aside$/.test(element.textContent ?? ''))).toHaveLength(1)
    expect(visible('40%')).toHaveLength(1)
  })

  it('says there is nothing committed instead of rendering an empty cycle block', () => {
    renderBar({ activeGoals: [], paces: new Map(), requiredPerCycleTotal: 0, fundedThisCycleTotal: 0 })
    expect(screen.getByText('No commitments yet')).toBeTruthy()
    openDetails()
    expect(screen.queryByText(/set aside$/)).toBeNull()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  // The breakdown is arithmetic: balance, less what is held for bills and commitments, gives what is
  // free; on the Rewards tab, less what this cycle's commitments still need, gives what is safe.
  it('spells the rewards breakdown out down to what is safe to spend', () => {
    renderRewardsBar({ balance: 1000, billsReserved: 50, totalEarmarked: 300, unassigned: 700, outstandingThisCycleTotal: 120 })
    openDetails()
    const rows = [...document.querySelectorAll('dl > div')].map(row => [row.querySelector('dt')?.textContent, row.querySelector('dd')?.textContent])
    expect(rows).toEqual([
      ['Rewards balance', 'RM 1050.00'],
      ['Bills still to pay', '− RM 50.00'],
      ['Set aside for commitments', '− RM 300.00'],
      ['Free to spend', 'RM 700.00'],
      ['Due to commitments', '− RM 120.00'],
      ['Safe to spend', 'RM 580.00'],
    ])
    expect(screen.getByText('RM 580.00', { selector: 'span.text-title' })).toBeTruthy()
  })

  it('keeps the pool breakdown folded on a phone while every row shows its cycle figures', () => {
    asMobile()
    const cyclePace = pace({ requiredPerCycle: 60, fundedThisCycle: 60 })
    const single = summary({
      activeGoals: [goal],
      paces: new Map([[7, cyclePace]]),
      requiredPerCycleTotal: 60,
      fundedThisCycleTotal: 60,
    })
    render(
      <>
        <RewardsPoolBar
          summary={single}
          expectedInflow={379.2}
          formatSensitive={money}
          hideSensitive={false}
          isOffline={false}
          onFundCycle={() => undefined}
        />
        <SavingsGoalCard
          goal={goal}
          pace={cyclePace}
          status="onPace"
          formatSensitive={money}
          hideSensitive={false}
          isSyncing={false}
          isDeleting={false}
          onEdit={() => undefined}
          onDelete={() => undefined}
          onComplete={() => undefined}
          onTopUp={() => undefined}
          onRelease={() => undefined}
        />
      </>,
    )

    expect(visible('Set aside for commitments')).toHaveLength(0)
    expect(document.querySelectorAll('[data-figure="needed"]')).toHaveLength(1)
    expect(visible('Cycle funded')).toHaveLength(1)

    openDetails(0)
    expect(visible('Set aside for commitments')).toHaveLength(1)
  })

  it('reports a paced cycle as a status line, never as a disabled button', () => {
    renderBar()
    const funded = screen.getAllByText('Funded this cycle')
    expect(funded.length).toBeGreaterThan(0)
    expect(funded.every(node => node.closest('button') === null)).toBe(true)
    expect(screen.queryByRole('button', { name: /set aside/i })).toBeNull()
  })

  it('offers the funding button, with the outstanding amount on it, while the cycle is short', () => {
    renderBar({ fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105 })
    expect(screen.getByRole('button', { name: /Set aside RM 105\.00/ })).toBeTruthy()
    expect(screen.queryByText('Funded this cycle')).toBeNull()
  })

  // The waterfall grants min(outstanding, free), so the button has to name the amount that will
  // actually move. Labelled with the outstanding figure it promised money the pool did not hold.
  it('names what the free balance can actually cover, not what the cycle owes', () => {
    renderBar({ fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105, unassigned: 40 })
    expect(screen.getByRole('button', { name: /Set aside RM 40\.00/ })).toBeTruthy()
  })

  it('leads with over-commitment and keeps the guidance in the detail tail', () => {
    renderBar({ balance: 120, totalEarmarked: 175, unassigned: 0 })
    expect(screen.getByText(/claim RM 55\.00 more than your rewards holds/)).toBeTruthy()

    openDetails()
    expect(screen.getByText(/release money from a commitment/)).toBeTruthy()
  })

  it('lets an unreachable pace outrank the cycle bookkeeping on the status line', () => {
    renderBar({ paceShortfall: 60, fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105 })
    expect(screen.getByText(/RM 60\.00 over budget/)).toBeTruthy()
    expect(screen.queryByText(/still to set aside across/)).toBeNull()
  })

  it('stays quiet about over-commitment while the balance covers the earmarks', () => {
    renderBar()
    expect(screen.queryByText(/more than your rewards holds/)).toBeNull()
  })
})

describe('SavingsGoalCard cycle share', () => {
  const figure = (name: 'funded' | 'needed' | 'to-go' | 'status') => document.querySelector(`[data-figure="${name}"]`)?.textContent

  it('shows what went in out of what the cycle needs, and what is left, with no toggle', () => {
    renderCard({ fundedThisCycle: 70, outstandingThisCycle: 105 })
    expect(figure('needed')).toBe('RM 175.00')
    expect(figure('funded')).toBe('RM 70.00')
    expect(figure('to-go')).toBe('RM 105.00 to go')
    expect(screen.getByText((_, element) => element?.tagName === 'P'
      && element.textContent === 'RM 70.00 of RM 175.00 this cycle')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: /40% of this cycle funded/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Details/ })).toBeNull()
  })

  it('marks a paced cycle done', () => {
    renderCard()
    expect(figure('funded')).toBe('RM 175.00')
    expect(figure('status')).toBe('Cycle funded')
    expect(screen.getByRole('progressbar', { name: /100% of this cycle funded/ })).toBeTruthy()
  })

  // A ready commitment keeps the same two-line strip as one still being funded, so rows line up.
  it('says the commitment is ready once it is fully funded, in the same strip shape', () => {
    renderCard({ isFunded: true, remaining: 0 })
    expect(screen.getByText('Fully set aside')).toBeTruthy()
    expect(screen.getByText('Ready to use')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: 'Commitment fully set aside' })).toBeTruthy()
    expect(figure('needed')).toBeUndefined()
  })

  it('shows the saved total, funding bucket and deadline on one meta line, with repeating said by an icon', () => {
    renderCard({ cyclesRemaining: 5 })
    expect(screen.getByText('repeats every 3 months')).toBeTruthy()
    expect(screen.getByText((_, element) => element?.tagName === 'P'
      && /^RM 175\.00 of RM 350\.00 · Rewards · by \w{3} \d{4}$/.test(element.textContent ?? ''))).toBeTruthy()
  })

  it('shows zero before funding and masks the figures in sensitive mode', () => {
    renderCard({ fundedThisCycle: 0, outstandingThisCycle: 175 })
    expect(figure('funded')).toBe('RM 0.00')

    cleanup()
    // Amounts go through the app's masking formatter; what the card derives from them must not leak.
    renderCard({ fundedThisCycle: 56.78, outstandingThisCycle: 118.22 }, {}, { hideSensitive: true })
    expect(screen.queryByText(/%/)).toBeNull()
    expect(screen.getByRole('progressbar', { name: 'Share of this cycle funded' }).getAttribute('aria-valuenow')).toBeNull()
  })

  // One action on the row -- the one the commitment needs next -- and the rest in its menu, so no
  // action is lost while the row stops carrying three loose buttons.
  it('keeps adding money on the row while short, with every other action in the menu', async () => {
    const onComplete = vi.fn()
    renderCard({}, { onComplete })
    const topUp = screen.getByRole('button', { name: 'Add money to Car Maintenance' })
    expect(screen.queryByRole('button', { name: 'Complete this cycle for Car Maintenance' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Car Maintenance' }))

    expect(await screen.findByRole('menuitem', { name: 'Delete' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Release money' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeTruthy()
    expect(topUp).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Complete this cycle' }))
    expect(onComplete).toHaveBeenCalledWith(7)
  })

  it('puts completing on the row once the commitment is fully funded', () => {
    const onComplete = vi.fn()
    renderCard({ isFunded: true, remaining: 0 }, { onComplete })
    const done = screen.getByRole('button', { name: 'Complete this cycle for Car Maintenance' })
    fireEvent.click(done)
    expect(onComplete).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Add money to Car Maintenance' })).toBeNull()

    // Done and Add money are the same icon-sized control, so the rows' action columns line up.
    cleanup()
    renderCard()
    const topUp = screen.getByRole('button', { name: 'Add money to Car Maintenance' })
    expect(topUp.className).toBe(done.className)
  })

  it('shows Add interest menu item only when onAddInterest is provided', () => {
    renderCard()
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Car Maintenance' }))
    expect(screen.queryByRole('menuitem', { name: 'Add interest' })).toBeNull()

    const onAddInterest = vi.fn()
    renderCard({}, { onAddInterest }, { goal: { id: 7, name: 'Pocket 2', earmarkedAmount: 50, targetAmount: 200 } })
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Pocket 2' }))
    const item = screen.getByRole('menuitem', { name: 'Add interest' })
    expect(item).toBeTruthy()
    fireEvent.click(item)
    expect(onAddInterest).toHaveBeenCalledTimes(1)
  })

  it('disables Add interest at target', () => {
    const onAddInterest = vi.fn()
    renderCard({}, { onAddInterest }, { goal: { id: 8, name: 'Funded Pocket', earmarkedAmount: 200, targetAmount: 200 } })
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Funded Pocket' }))
    const atTargetItem = screen.getByRole('menuitem', { name: 'Add interest' })
    expect(atTargetItem.getAttribute('aria-disabled')).toBe('true')
    expect(atTargetItem.getAttribute('title')).toBe('Raise the target before adding more')
    fireEvent.click(atTargetItem)
    expect(onAddInterest).not.toHaveBeenCalled()
  })

  it('disables Add interest when hideSensitive', () => {
    const onAddInterest = vi.fn()
    renderCard({}, { onAddInterest }, { goal: { id: 9, name: 'Hidden Pocket', earmarkedAmount: 50, targetAmount: 200 }, hideSensitive: true })
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Hidden Pocket' }))
    const hiddenItem = screen.getByRole('menuitem', { name: 'Add interest' })
    expect(hiddenItem.getAttribute('aria-disabled')).toBe('true')
    expect(hiddenItem.getAttribute('title')).toBe('Unhide balances to add interest')
    fireEvent.click(hiddenItem)
    expect(onAddInterest).not.toHaveBeenCalled()
  })
})

describe('RewardCard management actions', () => {
  it('warns when a claimable reward would consume this cycle\'s goal pace', () => {
    renderRewardCard(200, 300)
    expect(screen.getByText(/Leaves commitments/)).toBeTruthy()
    expect(screen.getByText('RM 50.00')).toBeTruthy()
  })

  it('does not warn when the claim leaves enough free money for the goal pace', () => {
    renderRewardCard(300, 300)
    expect(screen.queryByText(/Leaves commitments/)).toBeNull()
  })

  // Claim only appears once the free money covers the price; until then the row says how much is
  // still needed instead of showing a button that cannot be pressed.
  it('says what is still needed instead of offering a Claim it cannot honour', () => {
    renderRewardCard(100, 100)
    expect(screen.queryByRole('button', { name: /^Claim/ })).toBeNull()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && /Need RM 150\.00 more/.test(element.textContent ?? ''))).toBeTruthy()
  })

  it('reads as ready to claim when nothing else needs the money', () => {
    renderRewardCard(300, 300)
    expect(screen.getByText('Ready to claim')).toBeTruthy()
  })

  it('keeps Claim in place while offering the rest in a menu', async () => {
    renderRewardCard(300, 300)
    const claimButton = screen.getByRole('button', { name: 'Claim Noise-cancelling headphones' })

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Noise-cancelling headphones' }))

    expect(await screen.findByRole('menuitem', { name: 'Edit' })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: 'Save toward this next' })).toBeTruthy()
    expect(claimButton).toBeTruthy()
  })

  it('keeps masked figures off the tile and out of the menu', () => {
    render(
      <RewardCard
        item={reward}
        isFocused={false}
        claimableBalance={100}
        freeAfterGoalPace={100}
        formatSensitive={() => '......'}
        hideSensitive
        isSyncing={false}
        isDeleting={false}
        onClaim={() => undefined}
        onFocus={() => undefined}
        onEdit={() => undefined}
        onDelete={() => undefined}
      />,
    )

    expect(screen.queryByText(money(250))).toBeNull()
    expect(screen.queryByText(money(100))).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'More actions for Noise-cancelling headphones' }))
    expect(screen.getByRole('menuitem', { name: 'Edit' }).getAttribute('title')).toBe('Unhide balances to edit')
  })
})
it('reserves 100% for fully covered commitment and cycle targets', () => {
  renderCard({ remaining: 0.01, outstandingThisCycle: 0.01, fundedThisCycle: 174.99 },
    {}, { goal: { earmarkedAmount: 349.99 } })
  expect(screen.getByText('99%')).toBeTruthy()
  expect(screen.getByRole('progressbar', { name: /99% of this cycle funded/ })).toBeTruthy()
})
