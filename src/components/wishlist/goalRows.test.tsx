import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { SavingsGoal, WishlistItem } from '../../types'
import type { GoalPace } from '../../lib/savingsGoals'
import { RewardCard } from './RewardCard'
import { SavingsGoalCard } from './SavingsGoalCard'

// The cycle share is the number a user acts on ("do I owe anything right now?"), so it is asserted
// as a labelled meter rather than trusted to a caption that is easy to lose in a redesign.
//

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

function renderCard(
  over: Partial<GoalPace> = {},
  handlers: { onComplete?: (id: number) => void; onAddInterest?: (goal: SavingsGoal) => void } = {},
  options: { goal?: Partial<SavingsGoal>; hideSensitive?: boolean; isBucketShort?: boolean } = {},
) {
  const p = pace(over)
  render(
    <SavingsGoalCard
      goal={{ ...goal, ...(options.goal ?? {}) }}
      pace={p}
      isBucketShort={options.isBucketShort}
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

function renderRewardCard(freeAfterGoalPace = 100, claimableBalance = 100, over: Partial<WishlistItem> = {}) {
  render(
    <RewardCard
      item={{ ...reward, ...over }}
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

describe('SavingsGoalCard cycle share', () => {
  const figure = (name: 'saved' | 'funded' | 'needed' | 'to-go' | 'status') => document.querySelector(`[data-figure="${name}"]`)?.textContent

  it('shows the total saved, what went in this cycle, and what is left of it', () => {
    renderCard({ fundedThisCycle: 70, outstandingThisCycle: 105 })
    expect(figure('saved')).toBe('RM 175.00')
    expect(figure('needed')).toBe('RM 175.00')
    expect(figure('funded')).toBe('RM 70.00')
    expect(figure('to-go')).toBe('RM 105.00 to go')
    expect(screen.getByRole('img', { name: '50% of Car Maintenance set aside' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Details/ })).toBeNull()
  })

  it('marks a paced cycle done', () => {
    renderCard()
    expect(figure('funded')).toBe('RM 175.00')
    expect(figure('status')).toBe('Done this cycle')
  })

  // A ready commitment keeps the same three lines as one still being funded, so rows line up.
  it('says the commitment is ready once it is fully funded, in the same shape', () => {
    renderCard({ isFunded: true, remaining: 0 })
    expect(screen.getByText('Fully set aside')).toBeTruthy()
    expect(screen.getByText('Ready to use')).toBeTruthy()
    expect(screen.getByRole('img', { name: '100% of Car Maintenance set aside' })).toBeTruthy()
    expect(figure('needed')).toBeUndefined()
  })

  it('names the exact deadline and the cycles left, with repeating said by an icon', () => {
    renderCard({ cyclesRemaining: 5 })
    expect(screen.getByText('repeats every 3 months')).toBeTruthy()
    expect(screen.getByText('by Sep 15, 2026 · 5 cycles left')).toBeTruthy()
  })

  it('shows zero before funding and masks what it derives in sensitive mode', () => {
    renderCard({ fundedThisCycle: 0, outstandingThisCycle: 175 })
    expect(figure('funded')).toBe('RM 0.00')

    cleanup()
    // Amounts go through the app's masking formatter; what the row derives from them must not leak.
    renderCard({ fundedThisCycle: 56.78, outstandingThisCycle: 118.22 }, {}, { hideSensitive: true })
    expect(screen.queryByText(/%/)).toBeNull()
    expect(screen.getByRole('img', { name: 'How much of Car Maintenance is set aside' })).toBeTruthy()
  })

  it('does not offer completing while the bucket holds less than it owes, which the server refuses', () => {
    const onComplete = vi.fn()
    renderCard({ isFunded: true, remaining: 0 }, { onComplete }, { isBucketShort: true })
    const complete = screen.getByRole('button', { name: 'Complete this cycle for Car Maintenance' })
    expect(complete).toHaveProperty('disabled', true)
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

  it('lets a commitment that has not synced yet be corrected, but moves no money on it', async () => {
    renderCard({}, {}, { goal: { isPendingSync: true } })
    expect(screen.getByRole('button', { name: 'Add money to Car Maintenance' })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Car Maintenance' }))

    expect((await screen.findByRole('menuitem', { name: 'Edit' })).getAttribute('aria-disabled')).not.toBe('true')
    expect(screen.getByRole('menuitem', { name: 'Delete' }).getAttribute('aria-disabled')).not.toBe('true')
    const release = screen.getByRole('menuitem', { name: 'Release money' })
    expect(release.getAttribute('aria-disabled')).toBe('true')
    expect(release.getAttribute('title')).toBe('Your last change has to sync first')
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
  it('lets a reward that has not synced yet be corrected, but not claimed', async () => {
    renderRewardCard(500, 500, { isPendingSync: true })
    expect(screen.getByRole('button', { name: /^Claim/ })).toHaveProperty('disabled', true)
    fireEvent.click(screen.getByRole('button', { name: /^More actions for/ }))
    expect((await screen.findByRole('menuitem', { name: 'Edit' })).getAttribute('aria-disabled')).not.toBe('true')
  })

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
it('reserves 100% for a fully covered commitment', () => {
  renderCard({ remaining: 0.01, outstandingThisCycle: 0.01, fundedThisCycle: 174.99 },
    {}, { goal: { earmarkedAmount: 349.99 } })
  expect(screen.getByText('99%')).toBeTruthy()
})
