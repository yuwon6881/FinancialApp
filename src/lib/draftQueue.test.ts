import { describe, expect, it } from 'vitest'
import { balancesBeforeDraft, coversCommitmentMove, describeDraftShortfall, draftToTransaction, reviewDraftBuckets, totalDrafts } from './draftQueue'
import type { DraftTransaction, SavingsGoal } from '../types'

const draft = (id: string, amount: number, ledgerCategory: string, extra: Partial<DraftTransaction> = {}): DraftTransaction => ({
  id, amount, ledgerCategory, date: '2026-12-30', description: id, category: 'Food', ...extra,
})
const categories = [
  { name: 'Essentials', remaining: 100 }, { name: 'Growth', remaining: 0 },
  { name: 'Stability', remaining: 0 }, { name: 'Rewards', remaining: 300 },
]
const holiday = { id: 1, name: 'Holiday', fundingBucket: 'Rewards', earmarkedAmount: 200, targetAmount: 500, status: 'active' } as unknown as SavingsGoal
const context = { categories, savingsGoals: [holiday], reservedBills: {}, cycleEnd: '2027-01-27' }

describe('reviewing a queue against its buckets', () => {
  it('adds the drafts up, so the one that tips the bucket over says so', () => {
    const reviews = reviewDraftBuckets([draft('a', -60, 'Essentials'), draft('b', -60, 'Essentials')], context)

    expect(reviews.has('a')).toBe(false)
    expect(reviews.get('b')?.warning).toMatchObject({ bucket: 'Essentials', shortfall: 20 })
    expect(reviews.get('b')?.needsConfirmation).toBe(false)
  })

  it('counts money coming in first, wherever it stands in the queue', () => {
    const queue = [draft('rent', -500, 'Essentials'), draft('salary', 1000, 'IncomeSplit:50,20,20,10')]
    expect(reviewDraftBuckets(queue, context).size).toBe(0)
    expect(balancesBeforeDraft(queue, 'rent', categories, context.cycleEnd).find(row => row.name === 'Essentials')?.remaining).toBe(600)
  })

  it('leaves a draft dated in a later cycle out of this one', () => {
    expect(reviewDraftBuckets([draft('later', -500, 'Essentials', { date: '2027-01-28' })], context).size).toBe(0)
  })

  it('holds a transfer that takes commitment money until that transfer is agreed to', () => {
    const first = draft('first', 60, 'Transfer:Rewards->Growth')
    const second = draft('second', 60, 'Transfer:Rewards->Growth')
    const review = reviewDraftBuckets([first, second], context)
    expect(review.has('first')).toBe(false)
    expect(review.get('second')).toMatchObject({ needsConfirmation: true, warning: { shortfall: 20 } })

    const agreed = { ...second, confirmedCommitmentMove: { source: 'Rewards', amount: 60, shortfall: 20 } }
    expect(reviewDraftBuckets([first, agreed], context).get('second')?.needsConfirmation).toBe(false)
    // Another draft added above leaves the commitments shorter than what was agreed to.
    expect(reviewDraftBuckets([draft('more', -50, 'Rewards'), first, agreed], context).get('second')?.needsConfirmation).toBe(true)
  })

  it('only warns about a spend that reaches commitment money', () => {
    expect(reviewDraftBuckets([draft('spend', -150, 'Rewards')], context).get('spend')).toMatchObject({ needsConfirmation: false })
  })

  it('says nothing while the balances are still loading', () => {
    expect(reviewDraftBuckets([draft('a', -500, 'Essentials')], { ...context, categories: undefined }).size).toBe(0)
  })

  it('words the shortfall in one line', () => {
    const money = (value: number) => `RM ${value}`
    const line = (needs: { bills: number; goals: number; target: number }) =>
      describeDraftShortfall({ bucket: 'Rewards', shortfall: 20, needs }, money)
    expect(line({ bills: 0, goals: 0, target: 0 })).toBe('Takes Rewards RM 20 below zero')
    expect(line({ bills: 5, goals: 0, target: 0 })).toBe('Leaves Rewards RM 20 short for bills')
    expect(line({ bills: 5, goals: 9, target: 0 })).toBe('Leaves Rewards RM 20 short for bills and commitments')
    expect(line({ bills: 0, goals: 9, target: 0 })).toBe('Leaves Rewards RM 20 short for commitments')
    expect(line({ bills: 0, goals: 0, target: 90 })).toBe('Leaves Rewards RM 20 below its target')
  })
})

describe('coversCommitmentMove', () => {
  const agreed = { source: 'Rewards', amount: 60, shortfall: 20 }
  it('covers the same move and nothing larger', () => {
    expect(coversCommitmentMove(agreed, agreed)).toBe(true)
    expect(coversCommitmentMove(agreed, { ...agreed, shortfall: 10 })).toBe(true)
    expect(coversCommitmentMove(agreed, { ...agreed, shortfall: 21 })).toBe(false)
    expect(coversCommitmentMove(agreed, { ...agreed, amount: 61 })).toBe(false)
    expect(coversCommitmentMove(agreed, { ...agreed, source: 'Essentials' })).toBe(false)
    expect(coversCommitmentMove(null, agreed)).toBe(false)
  })
})

describe('totalDrafts', () => {
  it('keeps spending, income and moved money apart', () => {
    expect(totalDrafts([
      draft('a', -12.5, 'Essentials'), draft('b', -7.5, 'Rewards'), draft('c', 3000, 'IncomeSplit:50,20,20,10'),
      draft('d', 40, 'Transfer:Rewards->Growth'), draft('e', 5, 'AccountMove'),
    ])).toEqual({ moneyOut: 20, moneyIn: 3000, moved: 45 })
  })
})

describe('draftToTransaction', () => {
  it('leaves what belongs to this device behind', () => {
    const sent = draftToTransaction(draft('d', -5, 'Essentials', {
      ledgerId: 'tx-1', isPendingSync: true, confirmedCommitmentMove: { source: 'Rewards', amount: 1, shortfall: 1 },
    }), 'tx-1', '2026-12-30T00:00:00.000Z')
    expect(sent).toEqual({
      id: 'tx-1', amount: -5, ledgerCategory: 'Essentials', date: '2026-12-30', description: 'd', category: 'Food',
      postedAt: '2026-12-30T00:00:00.000Z',
    })
  })
})
