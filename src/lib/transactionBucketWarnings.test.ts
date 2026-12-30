import { describe, expect, it } from 'vitest'
import { describeOutflowWarning, getBucketImpact, getBucketOutflowWarning, getPaymentBucketPreview, nameCommitments, outflowWarningRows, outflowUsesCommitments, type BucketOutflowWarning } from './transactionBucketWarnings'
import type { ActiveRecurringPayment, CategorySummary, SavingsGoal } from '../types'

const words = (warning: BucketOutflowWarning | null) => warning && describeOutflowWarning(warning, value => `RM ${value}`)

function cat(name: string, remaining: number): CategorySummary {
  return {
    name,
    allocation: 0.5,
    budget: remaining,
    spent: 0,
    remaining,
    target: remaining,
    incomeAllocated: 0,
    netChange: remaining,
  }
}

it.each(['Essentials', 'Growth', 'Stability', 'Rewards'] as const)('reserves earlier unpaid %s bills', bucket => {
  expect(getBucketOutflowWarning({
    bucket, amount: 750,
    context: { categories: [cat(bucket, 1000)], reservedBills: { [bucket]: 300 } },
  })?.shortfall).toBe(50)
})

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Goal',
    targetAmount: 500,
    earmarkedAmount: 300,
    targetDate: '2026-12-31',
    priority: 'Medium',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    cycleFundedAmount: 0,
    createdAt: '2026-01-01',
    fundingBucket: 'Rewards',
    ...overrides,
  }
}

function bill(ledgerCategory: string, amount: number, status: 'Pending' | 'PartiallyPaid' | 'Paid' | 'Discarded' = 'Pending'): ActiveRecurringPayment {
  return {
    id: 'rec-1',
    recurringPaymentId: 'rec-1',
    name: 'Bill',
    amount,
    category: 'Bills',
    ledgerCategory,
    dueDate: '2026-08-15',
    status,
    isPaid: status === 'Paid',
    isDiscarded: status === 'Discarded',
  }
}

describe('getBucketOutflowWarning', () => {
  it('returns null for zero, negative, or invalid amounts', () => {
    const context = { categories: [cat('Essentials', 1000)] }
    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: 0, context })).toBeNull()
    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: -50, context })).toBeNull()
    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: Number.NaN, context })).toBeNull()
  })

  it('returns null when outflow is within safe headroom for Essentials', () => {
    const context = {
      categories: [cat('Essentials', 1000)],
      activeRecurringPayments: [bill('Essentials', 300)],
      savingsGoals: [goal({ fundingBucket: 'Essentials', earmarkedAmount: 200 })],
    }
    // Safe headroom is 1000 - 300 - 200 = 500. Spending 400 is fine.
    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: 400, context })).toBeNull()
  })

  it('warns when Essentials outflow leaves upcoming bills short', () => {
    const context = {
      categories: [cat('Essentials', 1000)],
      activeRecurringPayments: [bill('Essentials', 400)],
    }
    // Safe headroom is 1000 - 400 = 600. Spending 750 leaves 150 shortfall.
    const warning = getBucketOutflowWarning({ bucket: 'Essentials', amount: 750, context })
    expect(warning).not.toBeNull()
    expect(warning?.bucket).toBe('Essentials')
    expect(warning?.shortfall).toBe(150)
    expect(words(warning)).toEqual({ title: 'RM 150 short for bills', detail: 'Essentials still has to cover RM 400 in bills. You can still save it.' })
  })

  it('reserves only the remainder of a partially paid bill', () => {
    const partial = { ...bill('Essentials', 400, 'PartiallyPaid'), paidAmount: 250, remainingAmount: 150 }
    const context = { categories: [cat('Essentials', 1000)], activeRecurringPayments: [partial] }

    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: 850, context })).toBeNull()
    expect(getBucketOutflowWarning({ bucket: 'Essentials', amount: 900, context })?.shortfall).toBe(50)
  })

  it('warns when Essentials outflow leaves both upcoming bills and commitments short', () => {
    const context = {
      categories: [cat('Essentials', 1000)],
      activeRecurringPayments: [bill('Essentials', 300)],
      savingsGoals: [goal({ fundingBucket: 'Essentials', earmarkedAmount: 200 })],
    }
    // Safe headroom is 1000 - 300 - 200 = 500. Spending 700 leaves 200 shortfall.
    const warning = getBucketOutflowWarning({ bucket: 'Essentials', amount: 700, context })
    expect(warning).not.toBeNull()
    expect(warning?.shortfall).toBe(200)
    expect(words(warning)).toEqual({ title: 'RM 200 short for bills and commitments', detail: 'Essentials still has to cover RM 300 in bills and RM 200 set aside for Goal. You can still save it.' })
  })

  it('warns when Rewards outflow dips into commitment earmarks', () => {
    const context = {
      categories: [cat('Rewards', 800)],
      savingsGoals: [goal({ fundingBucket: 'Rewards', earmarkedAmount: 500 })],
    }
    // Safe headroom is 800 - 500 = 300. Transferring 450 dips into earmarks by 150.
    const warning = getBucketOutflowWarning({ bucket: 'Rewards', amount: 450, context })
    expect(warning).not.toBeNull()
    expect(warning?.bucket).toBe('Rewards')
    expect(warning?.shortfall).toBe(150)
    expect(words(warning)).toEqual({ title: 'RM 150 short for commitments', detail: 'Rewards still has to cover RM 500 set aside for Goal. You can still save it.' })
  })

  it('warns when Stability outflow drops below Stability fund target', () => {
    const context = {
      categories: [cat('Stability', 10000)],
      targetStabilityFund: 10000,
    }
    // Safe headroom is 10000 - 10000 = 0. Any spending leaves a shortfall against target.
    const warning = getBucketOutflowWarning({ bucket: 'Stability', amount: 500, context })
    expect(warning).not.toBeNull()
    expect(warning?.bucket).toBe('Stability')
    expect(warning?.shortfall).toBe(500)
    expect(words(warning)).toEqual({ title: 'RM 500 below your Stability target', detail: 'Your target is RM 10000. You can still save it.' })
  })

  it('warns when Growth outflow dips into commitment earmarks alone or with pending bills', () => {
    const earmarksOnly = {
      categories: [cat('Growth', 1000)],
      savingsGoals: [goal({ fundingBucket: 'Growth', earmarkedAmount: 400 })],
    }
    const earmarkWarning = getBucketOutflowWarning({ bucket: 'Growth', amount: 750, context: earmarksOnly })
    expect(earmarkWarning?.bucket).toBe('Growth')
    expect(earmarkWarning?.shortfall).toBe(150)
    expect(words(earmarkWarning)?.title).toBe('RM 150 short for commitments')

    const withBills = {
      categories: [cat('Growth', 1000)],
      activeRecurringPayments: [bill('Growth', 250)],
      savingsGoals: [goal({ fundingBucket: 'Growth', earmarkedAmount: 400 })],
    }
    const combinedWarning = getBucketOutflowWarning({ bucket: 'Growth', amount: 500, context: withBills })
    expect(combinedWarning?.shortfall).toBe(150)
    expect(words(combinedWarning)?.title).toBe('RM 150 short for bills and commitments')

    const billsOnly = {
      categories: [cat('Growth', 1000)],
      activeRecurringPayments: [bill('Growth', 300)],
    }
    const billsWarning = getBucketOutflowWarning({ bucket: 'Growth', amount: 800, context: billsOnly })
    expect(billsWarning?.shortfall).toBe(100)
    expect(words(billsWarning)?.title).toBe('RM 100 short for bills')
  })

  it('warns when Stability outflow dips into commitment earmarks with or without a target', () => {
    const withoutTarget = {
      categories: [cat('Stability', 1000)],
      savingsGoals: [goal({ fundingBucket: 'Stability', earmarkedAmount: 600 })],
    }
    const earmarkOnly = getBucketOutflowWarning({ bucket: 'Stability', amount: 500, context: withoutTarget })
    expect(earmarkOnly?.shortfall).toBe(100)
    expect(words(earmarkOnly)?.title).toBe('RM 100 short for commitments')

    const withTarget = {
      categories: [cat('Stability', 1000)],
      targetStabilityFund: 800,
      savingsGoals: [goal({ fundingBucket: 'Stability', earmarkedAmount: 600 })],
    }
    const both = getBucketOutflowWarning({ bucket: 'Stability', amount: 500, context: withTarget })
    expect(both?.shortfall).toBe(300)
    expect(words(both)).toEqual({ title: 'RM 300 below your Stability target', detail: 'Your target is RM 800. This also uses some of the RM 600 set aside for Goal. You can still save it.' })

    const targetOnly = getBucketOutflowWarning({ bucket: 'Stability', amount: 300, context: withTarget })
    expect(targetOnly?.shortfall).toBe(100)
    expect(words(targetOnly)?.detail).toBe('Your target is RM 800. You can still save it.')

    const bills = getBucketOutflowWarning({ bucket: 'Stability', amount: 300, context: { ...withTarget, savingsGoals: [], reservedBills: { Stability: 50 } } })
    expect(words(bills)).toEqual({ title: 'RM 150 below your Stability target', detail: 'Your target is RM 800, and RM 50 in bills still has to come out. You can still save it.' })
  })

  it('says a bucket goes below zero when nothing else was held in it', () => {
    const warning = getBucketOutflowWarning({ bucket: 'Essentials', amount: 120, context: { categories: [cat('Essentials', 100)] } })
    expect(words(warning)).toEqual({ title: 'RM 20 more than Essentials has left', detail: 'You can still save it. The bucket will go below zero.' })
  })

  it('handles edit mode by crediting back existing amount in the source bucket', () => {
    const context = {
      categories: [cat('Essentials', 400)], // Remaining after 100 was already spent
      activeRecurringPayments: [bill('Essentials', 300)],
    }
    // Baseline remaining is 400 + 100 = 500. Headroom is 500 - 300 = 200.
    // Changing the amount from 100 to 180 is within 200 headroom -> no warning.
    expect(getBucketOutflowWarning({
      bucket: 'Essentials',
      amount: 180,
      context,
      previousBucketDelta: -100,
    })).toBeNull()

    // Changing the amount from 100 to 250 -> 250 - 200 = 50 shortfall.
    const warning = getBucketOutflowWarning({
      bucket: 'Essentials',
      amount: 250,
      context,
      previousBucketDelta: -100,
    })
    expect(warning?.shortfall).toBe(50)
  })

  it('ignores completed or pending delete goals', () => {
    const context = {
      categories: [cat('Rewards', 800)],
      savingsGoals: [
        goal({ status: 'completed', earmarkedAmount: 500 }),
        goal({ isPendingDelete: true, earmarkedAmount: 300 }),
      ],
    }
    // Both goals are inactive/released -> headroom is 800. Spending 700 is fine.
    expect(getBucketOutflowWarning({ bucket: 'Rewards', amount: 700, context })).toBeNull()
  })
})

describe('getBucketImpact', () => {
  it('reports what the bucket has left before and after the amount', () => {
    expect(getBucketImpact({ bucket: 'Essentials', amount: 53, context: { categories: [cat('Essentials', 1240)] } }))
      .toEqual({ bucket: 'Essentials', before: 1240, after: 1187 })
  })

  it('adds an edited transaction back before taking the new amount', () => {
    expect(getBucketImpact({ bucket: 'Rewards', amount: 80, previousBucketDelta: -50, context: { categories: [cat('Rewards', 100)] } }))
      .toEqual({ bucket: 'Rewards', before: 100, after: 70 })
  })

  it('goes below zero rather than clamping, and stays quiet without an amount or a bucket summary', () => {
    expect(getBucketImpact({ bucket: 'Growth', amount: 30, context: { categories: [cat('Growth', 10)] } })?.after).toBe(-20)
    expect(getBucketImpact({ bucket: 'Growth', amount: 0, context: { categories: [cat('Growth', 10)] } })).toBeNull()
    expect(getBucketImpact({ bucket: 'Growth', amount: 5, context: { categories: [] } })).toBeNull()
  })
})

it.each(['Essentials', 'Growth', 'Rewards', 'Stability'] as const)('includes an existing %s deficit', bucket => {
  const context = { categories: [cat(bucket, -100)] }
  expect(getBucketOutflowWarning({ bucket, amount: 50, context })?.shortfall).toBe(150)
})

describe('naming commitments', () => {
  it('names the commitments an outflow reaches, the largest first', () => {
    const context = {
      categories: [cat('Rewards', 800)],
      savingsGoals: [
        goal({ id: 1, name: 'Car service', earmarkedAmount: 100 }),
        goal({ id: 2, name: 'Holiday', earmarkedAmount: 400 }),
      ],
    }
    const warning = getBucketOutflowWarning({ bucket: 'Rewards', amount: 450, context })

    expect(warning?.commitments).toEqual(['Holiday', 'Car service'])
    expect(words(warning)?.detail).toBe('Rewards still has to cover RM 500 set aside for Holiday and Car service. You can still save it.')
  })

  it('counts the rest once there are more than two', () => {
    expect(nameCommitments(['A', 'B', 'C'])).toBe('A and 2 other commitments')
    expect(nameCommitments([])).toBe('commitments')
  })

  it('tells a reach into commitments apart from one that only crosses bills or the target', () => {
    const withTarget = {
      categories: [cat('Stability', 1000)],
      targetStabilityFund: 800,
      savingsGoals: [goal({ fundingBucket: 'Stability', earmarkedAmount: 600 })],
    }
    const targetOnly = getBucketOutflowWarning({ bucket: 'Stability', amount: 300, context: withTarget })!
    const intoCommitments = getBucketOutflowWarning({ bucket: 'Stability', amount: 500, context: withTarget })!
    const billsOnly = getBucketOutflowWarning({ bucket: 'Essentials', amount: 750, context: { categories: [cat('Essentials', 1000)], reservedBills: { Essentials: 300 } } })!

    expect(outflowUsesCommitments(targetOnly)).toBe(false)
    expect(outflowUsesCommitments(intoCommitments)).toBe(true)
    expect(outflowUsesCommitments(billsOnly)).toBe(false)
  })
})

describe('paying a bill early or repaying a loan', () => {
  it.each(['Essentials', 'Growth', 'Stability', 'Rewards'] as const)('warns when a %s payment reaches money set aside for a commitment', bucket => {
    const preview = getPaymentBucketPreview(bucket, 400, {
      categories: [cat(bucket, 1000)],
      savingsGoals: [goal({ name: 'Holiday', earmarkedAmount: 700, fundingBucket: bucket })],
      targetStabilityFund: 0,
    })
    expect(preview?.impact).toEqual({ bucket, before: 1000, after: 600 })
    expect(preview?.warning).toMatchObject({ shortfall: 100, commitments: ['Holiday'] })
    expect(outflowUsesCommitments(preview!.warning!)).toBe(true)
  })

  it('does not count a bill the bucket already holds back as spending free money', () => {
    const due = bill('Essentials', 300)
    const context = {
      categories: [cat('Essentials', 1000)],
      reservedBills: { Essentials: 300 },
      activeRecurringPayments: [due],
      savingsGoals: [goal({ earmarkedAmount: 700, fundingBucket: 'Essentials' })],
    }
    // 1000 holds 300 for the bill and 700 for the commitment. Paying that bill spends its own reserve.
    expect(getPaymentBucketPreview('Essentials', 300, context, [due])?.warning).toBeNull()
    // A later bill paid early has no reserve, so the same 300 comes out of the commitment.
    expect(getPaymentBucketPreview('Essentials', 300, context)?.warning).toMatchObject({ shortfall: 300 })
  })

  it('previews nothing without today\'s figures, a bucket or an amount', () => {
    const context = { categories: [cat('Growth', 1000)] }
    expect(getPaymentBucketPreview('Growth', 100, undefined)).toBeNull()
    expect(getPaymentBucketPreview(undefined, 100, context)).toBeNull()
    expect(getPaymentBucketPreview('Income', 100, context)).toBeNull()
    expect(getPaymentBucketPreview('Growth', 0, context)).toBeNull()
  })
})

describe('outflowWarningRows', () => {
  const base = { bucket: 'Rewards' as const, shortfall: 100 }
  it('lists bills then what commitments hold, with every name', () => {
    expect(outflowWarningRows({ ...base, needs: { bills: 50, goals: 300, target: 0 }, commitments: ['Holiday', ' ', 'Car'] })).toEqual([
      { kind: 'bills', amount: 50 },
      { kind: 'commitments', amount: 300, names: ['Holiday', 'Car'] },
    ])
  })
  it('leads with the Stability target and names commitments only once the shortfall reaches them', () => {
    const stability = { bucket: 'Stability' as const, needs: { bills: 0, goals: 600, target: 800 }, commitments: ['Goal'] }
    expect(outflowWarningRows({ ...stability, shortfall: 150 })).toEqual([{ kind: 'target', amount: 800 }])
    expect(outflowWarningRows({ ...stability, shortfall: 300 })).toEqual([
      { kind: 'target', amount: 800 },
      { kind: 'commitments', amount: 600, names: ['Goal'] },
    ])
  })
  it('has nothing to list when the bucket simply goes below zero', () => {
    expect(outflowWarningRows({ ...base, needs: { bills: 0, goals: 0, target: 0 } })).toEqual([])
  })
})
