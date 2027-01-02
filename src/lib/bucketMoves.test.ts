import { describe, expect, it } from 'vitest'
import { datedAfter, splitBucketMoves } from './bucketMoves'

const row = (id: string, amount: number, category: string, ledgerCategory: string) => ({ id, amount, category, ledgerCategory })

describe('splitBucketMoves', () => {
  it('tells transfers, refunds, interest and corrections apart, and adds up to what was unexplained', () => {
    const rows = [
      row('salary', 1000, 'Salary', 'IncomeSplit:50,20,20,10'),
      row('allocation', 30, 'Salary', 'Transfer:Income->Stability'),
      row('hospital', -400, 'Health', 'Stability'),
      row('to-essentials', 250, 'Transfer', 'Transfer:Stability->Essentials'),
      row('back', 100, 'Transfer', 'Transfer:Rewards->Stability'),
      row('refund', 60, 'Health', 'Stability'),
      row('bank-interest', 4, 'Interest', 'Stability'),
      row('goal-interest-v2-1-a', 6, 'Adjustment', 'Stability'),
      row('fix', -15, 'Adjustment', 'Stability'),
      row('elsewhere', -80, 'Food', 'Essentials'),
      { ...row('removed', -999, 'Adjustment', 'Stability'), isPendingDelete: true },
    ]
    const netChange = 200 + 30 - 400 - 250 + 100 + 60 + 4 + 6 - 15
    const moves = splitBucketMoves({ name: 'Stability', incomeAllocated: 230, spent: 400, netChange }, rows)

    expect(moves.map(move => [move.label, move.amount])).toEqual([
      ['Moved in from other buckets', 100],
      ['Moved to other buckets', -250],
      ['Refunds and direct deposits', 60],
      ['Interest', 10],
      ['Balance corrections', -15],
    ])
    expect(230 - 400 + moves.reduce((sum, move) => sum + move.amount, 0)).toBe(netChange)
  })

  it('keeps what the rows at hand do not explain as one named remainder', () => {
    const bucket = { name: 'Growth', incomeAllocated: 100, spent: 0, netChange: -200 }
    expect(splitBucketMoves(bucket)).toEqual([{ kind: 'other', label: 'Moves and adjustments', amount: -300 }])
    expect(splitBucketMoves(bucket, [row('fix', -120, 'Adjustment', 'Growth')]).map(move => [move.label, move.amount]))
      .toEqual([['Balance corrections', -120], ['Other changes', -180]])
    // Adding up cents leaves dust, which is not a move.
    expect(splitBucketMoves({ ...bucket, netChange: 100 + 1e-10 })).toEqual([])
  })
})

describe('datedAfter', () => {
  it('counts only what later entries do to the bucket', () => {
    const on = (date: string, entry: ReturnType<typeof row>) => ({ ...entry, date })
    const rows = [
      on('2026-08-10', row('today', -40, 'Food', 'Essentials')),
      on('2026-08-11', row('salary', 1000, 'Salary', 'IncomeSplit:50,20,20,10')),
      on('2026-08-12T00:00:00Z', row('trip', -30.1, 'Travel', 'Essentials')),
      { ...on('2026-08-12', row('removed', -999, 'Food', 'Essentials')), isPendingDelete: true },
    ]
    expect(datedAfter('Essentials', rows, '2026-08-10')).toBe(469.9)
    expect(datedAfter('Rewards', rows, '2026-08-10')).toBe(100)
    expect(datedAfter('Essentials', rows, '2026-08-31')).toBe(0)
  })
})
