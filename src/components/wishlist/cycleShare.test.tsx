import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, WishlistItem } from '../../types'
import type { GoalPace, GoalPoolSummary } from '../../lib/savingsGoals'
import { RewardsPoolBar } from './RewardsPoolBar'
import { RewardCard } from './RewardCard'
import { SavingsGoalCard } from './SavingsGoalCard'

// The cycle share is the number a user acts on ("do I owe anything right now?"), so it is asserted
// as a labelled meter rather than trusted to a caption that is easy to lose in a redesign.
//
// Secondary figures now live behind a "Details" tail, closed by default at phone widths. Tests that
// assert one open it first; tests that assert the visible summary deliberately do not.

// Wide screens show the pool's tail open with no toggle at all, so there is nothing to press there.
const openDetails = (index = 0) => {
  const toggle = screen.queryAllByText('Details')[index]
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
  rewardsBalance: 550.4,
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
  it('uses distinct full-color segments and leads with the active view', () => {
    const { container, unmount } = renderBar()
    const commitmentsOrder = [...container.querySelectorAll('[data-pool-segment]')]
      .map(segment => segment.getAttribute('data-pool-segment'))
    expect(commitmentsOrder).toEqual(['committed', 'free'])
    unmount()

    const rewardsRender = renderRewardsBar()
    const rewardsSegments = [...rewardsRender.container.querySelectorAll<HTMLElement>('[data-pool-segment]')]
    expect(rewardsSegments.map(segment => segment.dataset.poolSegment)).toEqual(['free', 'committed'])
    expect(rewardsSegments[0].style.backgroundColor).not.toBe(rewardsSegments[1].style.backgroundColor)
  })

  // The pool's split bar is the only track on this card. The cycle's pacing reports as a figure
  // and a share, so the page does not stack a second bar here and a third on every goal card.
  it('shows funded against required, and its share, once the cycle is paced', () => {
    renderBar()
    openDetails()
    expect(screen.getByText(/of RM 175\.00 set aside/)).toBeTruthy()
    expect(screen.getByText(/· 100%/)).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
  })

  it('reports what is still owed and the share reached when the cycle is short', () => {
    renderBar({ fundedThisCycleTotal: 70, outstandingThisCycleTotal: 105 })
    // The shortfall is the visible status line; the figures behind it are a detail.
    expect(screen.getByText(/still to set aside across 2 commitments/)).toBeTruthy()
    openDetails()
    expect(screen.getByText(/of RM 175\.00 set aside/)).toBeTruthy()
    expect(screen.getByText(/· 40%/)).toBeTruthy()
  })

  it('says there is nothing committed instead of rendering an empty cycle block', () => {
    renderBar({ activeGoals: [], paces: new Map(), requiredPerCycleTotal: 0, fundedThisCycleTotal: 0 })
    expect(screen.getByText('No commitments yet')).toBeTruthy()
    openDetails()
    expect(screen.queryByText(/set aside/)).toBeNull()
  })

  // The pool panel, the Committed legend tile and the commitment card each used to spell out the
  // same figure, so with one commitment the page said it three times. The old fix suppressed the
  // pool panel for a single goal; each figure now has one home, so assert that directly.
  it('states each figure once when the pool and its only commitment are on screen together', () => {
    asMobile()
    // Use a cycle contribution distinct from the earmarked total.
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

    // The row carries the cycle contribution while both detail panels are collapsed.
    expect(visible(money(60))).toHaveLength(1)
    expect(visible(/of RM 60\.00 set aside/)).toHaveLength(0)
    expect(visible('Set aside for goals')).toHaveLength(0)
    expect(visible('Done for this cycle')).toHaveLength(1)

    // The earmarked total is the card's headline, and belongs to the card alone.
    expect(visible(money(175))).toHaveLength(1)

    // Opening the panels still exposes the pool and pacing context.
    openDetails(0)
    openDetails(1)
    expect(visible('Set aside for goals')).toHaveLength(1)
    expect(visible(/of RM 60\.00 set aside/)).toHaveLength(1)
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
    renderBar({ rewardsBalance: 120, totalEarmarked: 175, unassigned: 0 })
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
  it('shows what was set aside and what is still needed before opening details', () => {
    renderCard({ fundedThisCycle: 70, outstandingThisCycle: 105 })
    expect(visible((_, element) => element?.tagName === 'P'
      && /RM 70\.00 set aside this cycle/.test(element.textContent ?? ''))).toHaveLength(1)
    // The figure is set apart from its sentence, so match the whole status line.
    expect(screen.getByText((_, element) => element?.tagName === 'P'
      && /RM 105\.00 needed this cycle/.test(element.textContent ?? ''))).toBeTruthy()

    openDetails()
    // One bar per card: the commitment's own progress. This cycle's share is a figure beside it,
    // not a second track under it.
    expect(screen.getAllByRole('progressbar').length).toBe(1)
    expect(screen.getByText(/of RM 175\.00 · 40%/)).toBeTruthy()
  })

  it('marks a paced cycle done on the always-visible status line', () => {
    renderCard()
    expect(visible((_, element) => element?.tagName === 'P'
      && /RM 175\.00 set aside this cycle/.test(element.textContent ?? ''))).toHaveLength(1)
    expect(screen.getByText('Done for this cycle')).toBeTruthy()
    openDetails()
    expect(screen.getByText(/of RM 175\.00 · 100%/)).toBeTruthy()
  })

  it('says the commitment is ready once it is fully funded', () => {
    renderCard({ isFunded: true, remaining: 0 })
    expect(screen.getByText('Ready to use')).toBeTruthy()
    expect(screen.queryByText(/still to set aside/)).toBeNull()
    expect(screen.getByText('set aside this cycle')).toBeTruthy()
  })

  it('shows zero before funding and masks the new figure in sensitive mode', () => {
    renderCard({ fundedThisCycle: 0, outstandingThisCycle: 175 })
    expect(visible((_, element) => element?.tagName === 'P'
      && /RM 0\.00 set aside this cycle/.test(element.textContent ?? ''))).toHaveLength(1)

    renderCard({ fundedThisCycle: 56.78 }, {}, { hideSensitive: true })
    expect(screen.queryByText('RM 56.78')).toBeNull()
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
    fireEvent.click(screen.getByRole('button', { name: 'Complete this cycle for Car Maintenance' }))
    expect(onComplete).toHaveBeenCalledWith(7)
    expect(screen.queryByRole('button', { name: 'Add money to Car Maintenance' })).toBeNull()
  })

  it('opens the pacing details from the row figures', () => {
    asMobile()
    renderCard()
    const toggle = screen.getByRole('button', { name: /Car Maintenance.*Details/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Per cycle')).toBeNull()
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Per cycle')).toBeTruthy()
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
    expect(screen.queryByRole('button', { name: 'Claim' })).toBeNull()
    expect(screen.getByText((_, element) => element?.tagName === 'P' && /Need RM 150\.00 more/.test(element.textContent ?? ''))).toBeTruthy()
  })

  it('reads as ready to claim when nothing else needs the money', () => {
    renderRewardCard(300, 300)
    expect(screen.getByText('Ready to claim')).toBeTruthy()
  })

  it('keeps Claim in place while offering the rest in a menu', async () => {
    renderRewardCard(300, 300)
    const claimButton = screen.getByRole('button', { name: 'Claim' })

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
  openDetails()
  expect(screen.getByText('99%')).toBeTruthy()
  expect(screen.getByText(/of RM 175.00 .*99%/)).toBeTruthy()
})
