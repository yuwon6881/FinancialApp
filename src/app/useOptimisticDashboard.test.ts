import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DashboardData, Transaction } from '../types'
import type { QueuedOp } from '../lib/outbox'
import * as optimisticDashboard from '../lib/optimisticDashboard'
import { loadDashboardProjector, useOptimisticDashboard } from './useOptimisticDashboard'

const dashboard = {
  setting: { cycleDay: 28, selectedMonth: 'Aug', selectedYear: 2026 },
  stats: {},
  categories: [{ name: 'Essentials', remaining: 500, netChange: 0 }],
} as unknown as DashboardData
const transactions: Transaction[] = []
const expense = (id: string, amount: number): QueuedOp => ({
  id, type: 'add', entity: 'transaction', targetId: id, createdAt: 1, retryCount: 0,
  payload: { date: '2026-08-01', amount, category: 'Food', ledgerCategory: 'Essentials' },
})

describe('useOptimisticDashboard', () => {
  afterEach(() => vi.restoreAllMocks())

  it('moves the totals in the same render as the change, never one behind it', async () => {
    await loadDashboardProjector()
    const drawn: number[] = []
    const { rerender } = renderHook(({ ops }: { ops: QueuedOp[] }) => {
      const remaining = useOptimisticDashboard(dashboard, ops, transactions)!.categories[0].remaining
      drawn.push(remaining)
      return remaining
    }, { initialProps: { ops: [] as QueuedOp[] } })

    rerender({ ops: [expense('a', -50)] })
    rerender({ ops: [expense('a', -50), expense('b', -25)] })
    rerender({ ops: [] })

    expect(drawn).toEqual([500, 450, 425, 500])
  })

  it('keeps the saved totals when a change cannot be applied', async () => {
    await loadDashboardProjector()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(optimisticDashboard, 'computeOptimisticDashboard').mockImplementation(() => { throw new Error('unusual change') })

    const { result } = renderHook(() => useOptimisticDashboard(dashboard, [expense('a', -50)], transactions))

    await waitFor(() => expect(result.current).toBe(dashboard))
  })
})
