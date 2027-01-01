import { describe, expect, it, vi } from 'vitest'
import type { QueuedOp } from '../../lib/outbox'
import { createOutboxRefreshHandler, type UseOutboxRefreshOptions } from './useOutboxRefresh'

function makeOptions(overrides: Partial<UseOutboxRefreshOptions> = {}): UseOutboxRefreshOptions {
  return {
    pendingTransactionDocumentsRef: { current: new Map() },
    pendingTransactionDocumentDeletesRef: { current: new Map() },
    showToast: vi.fn(),
    getPendingOps: () => [],
    setError: vi.fn(),
    isServerAwakeRef: { current: true },
    setWishlist: vi.fn(),
    setSavingsGoals: vi.fn(),
    loanData: {
      hasLoadedFromServer: false,
      refresh: vi.fn().mockResolvedValue([]),
    } as unknown as UseOutboxRefreshOptions['loanData'],
    setRecurringPayments: vi.fn(),
    setAccounts: vi.fn(),
    setCategoriesList: vi.fn(),
    loadAll: vi.fn().mockResolvedValue(undefined),
    selectedMonth: 'Jul',
    selectedYear: 2026,
    unconfirmedSettingWritesRef: { current: new Map() },
    ...overrides,
  }
}

const op = (overrides: Partial<QueuedOp>): QueuedOp => ({
  id: 'op-1',
  entity: 'wishlistItem',
  type: 'add',
  targetId: '1',
  createdAt: 1,
  retryCount: 0,
  ...overrides,
})

describe('createOutboxRefreshHandler', () => {
  it('runs a full bootstrap when an outbox drain finishes before initial startup bootstrap completes', async () => {
    const loadAll = vi.fn().mockResolvedValue(undefined)
    const isServerAwakeRef = { current: false }
    const handler = createOutboxRefreshHandler(makeOptions({ loadAll, isServerAwakeRef }))

    await handler(
      [{ op: op({ entity: 'wishlistItem', type: 'add' }) }],
      { seen: true, requiresFull: false, slices: ['wishlist'] },
    )

    expect(loadAll).toHaveBeenCalledWith('Jul', 2026, true, true, undefined, undefined)
    expect(isServerAwakeRef.current).toBe(true)
  })

  it('does not skip initial bootstrap when a pre-wake drain returns empty refresh slices', async () => {
    const loadAll = vi.fn().mockResolvedValue(undefined)
    const isServerAwakeRef = { current: false }
    const handler = createOutboxRefreshHandler(makeOptions({ loadAll, isServerAwakeRef }))

    await handler(
      [{ op: op({ entity: 'settings', type: 'update', targetId: 'settings' }) }],
      { seen: true, requiresFull: false, slices: [] },
    )

    expect(loadAll).toHaveBeenCalledWith('Jul', 2026, true, true, undefined, undefined)
  })

  it('reconciles mounted investment, document, and loan views when a hinted refresh falls back to full bootstrap', async () => {
    const loadAll = vi.fn().mockResolvedValue(undefined)
    const loanRefresh = vi.fn().mockResolvedValue([])
    const investmentSync = vi.fn()
    const documentsSync = vi.fn()
    window.addEventListener('investment-sync', investmentSync)
    window.addEventListener('documents-sync', documentsSync)

    try {
      const handler = createOutboxRefreshHandler(makeOptions({
        loadAll,
        loanData: {
          hasLoadedFromServer: true,
          refresh: loanRefresh,
        } as unknown as UseOutboxRefreshOptions['loanData'],
      }))

      await handler(
        [
          { op: op({ id: 'op-inv', entity: 'investmentActivity', type: 'add', targetId: 'act-1' }) },
          { op: op({ id: 'op-doc', entity: 'vaultDocument', type: 'update', targetId: '9' }) },
          { op: op({ id: 'op-tx', entity: 'transaction', type: 'add', targetId: 'tx-1' }) },
        ],
        { seen: true, requiresFull: true, slices: [] },
      )

      expect(loadAll).toHaveBeenCalledWith('Jul', 2026, true, true, undefined, undefined)
      expect(loanRefresh).toHaveBeenCalledTimes(1)
      expect(investmentSync).toHaveBeenCalledTimes(1)
      expect(documentsSync).toHaveBeenCalledTimes(1)
    } finally {
      window.removeEventListener('investment-sync', investmentSync)
      window.removeEventListener('documents-sync', documentsSync)
    }
  })
})
