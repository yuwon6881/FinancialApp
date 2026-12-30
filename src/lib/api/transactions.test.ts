import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Transaction } from '../../types'
import { obfuscateAmount } from './amounts'
import { deleteTransaction, exportTransactionsCsv, fetchPagedTransactions, updateTransaction } from './transactions'

describe('fetchPagedTransactions', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('sends the wishlist-only relationship filter for all-cycle paging', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ items: [], total: 0, page: 1, pageSize: 10 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchPagedTransactions({ page: 1, pageSize: 10, wishlistFilter: 'only', sort: 'amount-desc' })

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('wishlistFilter')).toBe('only')
    expect(url.searchParams.get('sort')).toBe('amount-desc')
    expect(url.searchParams.get('all')).toBe('true')
  })

  it('sends exclusion modes without adding a second filter parameter', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ items: [], total: 0, page: 1, pageSize: 10 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchPagedTransactions({
      page: 1,
      pageSize: 10,
      recurringFilter: 'exclude',
      wishlistFilter: 'only',
    })

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('recurringFilter')).toBe('exclude')
    expect(url.searchParams.get('wishlistFilter')).toBe('only')
  })

  it('sends exact matching for server-backed Ledger searches', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({ items: [], total: 0, page: 1, pageSize: 10 }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await fetchPagedTransactions({ page: 1, pageSize: 10, search: 'Badminton', searchMode: 'exact' })

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('search')).toBe('Badminton')
    expect(url.searchParams.get('searchMode')).toBe('exact')
  })

  it('preserves the active sort and trims search for a full export', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => 'attachment; filename="ledger.csv"' },
      blob: async () => new Blob(['ledger']),
    })
    vi.stubGlobal('fetch', fetchMock)

    await exportTransactionsCsv({ search: '  coffee  ', sort: 'amount-asc' })

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.searchParams.get('search')).toBe('coffee')
    expect(url.searchParams.get('sort')).toBe('amount-asc')
  })
})

describe('changing an entry', () => {
  afterEach(() => vi.unstubAllGlobals())

  const entry: Transaction = {
    id: 'tx-1', date: '2026-06-15', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10, accountId: 'e1',
  }
  const answer = (status: number, body?: unknown) => {
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status }))
    vi.stubGlobal('fetch', fetchMock)
    return () => JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
  }

  it('sends what the edit started from, with no amount readable', async () => {
    const sent = answer(204)
    await updateTransaction('tx-1', { ...entry, amount: -12 }, { ...entry, isPendingSync: true })
    expect(sent()).toMatchObject({ amount: obfuscateAmount(-12), seen: { date: '2026-06-15', category: 'Food', amount: obfuscateAmount(-10) } })
    expect(sent().seen).not.toHaveProperty('isPendingSync')
  })

  it('leaves it out where an older copy of the entry is incomplete', async () => {
    const sent = answer(204)
    await updateTransaction('tx-1', entry, { id: 'tx-1', amount: -10 } as Transaction)
    expect(sent()).not.toHaveProperty('seen')
  })

  it('answers with the deleted entry, or with nothing from a server that sends none', async () => {
    answer(200, { ...entry, amount: obfuscateAmount(-10) })
    await expect(deleteTransaction('tx-1')).resolves.toMatchObject({ id: 'tx-1', amount: -10 })
    answer(204)
    await expect(deleteTransaction('tx-1')).resolves.toBeUndefined()
  })
})
