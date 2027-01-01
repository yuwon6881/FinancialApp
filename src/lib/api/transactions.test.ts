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

    const url = new URL(String(fetchMock.mock.calls[0][0]), 'https://example.test')
    expect(url.pathname).toMatch(/\/transactions\/export$/)
    expect(url.searchParams.get('search')).toBe('coffee')
    expect(url.searchParams.get('sort')).toBe('amount-asc')
  })

  it('forwards modern ledger filters, parses UTF-8 filenames, and surfaces API errors on export', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: { get: () => "attachment; filename*=UTF-8''ledger%202026.csv" },
      blob: async () => new Blob(['Date,Description\n']),
    }).mockResolvedValueOnce({
      ok: false,
      status: 503,
      headers: { get: () => null },
      json: async () => ({ message: 'Export temporarily unavailable' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await exportTransactionsCsv({
      search: 'visa',
      searchMode: 'terms',
      ledgerCategories: ['Essentials', 'Stability'],
      categories: ['Food'],
      txType: ['outflow', 'transfer'],
      reloadFilter: 'needs-put-back',
      accountIds: ['acc-1', 'acc-2'],
      startDate: '2026-01-01',
      endDate: '2026-06-30',
      minAmount: 10,
      maxAmount: 200,
      recurringFilter: 'exclude',
      wishlistFilter: 'only',
      sort: 'date-asc',
    })

    expect(result.filename).toBe('ledger 2026.csv')
    const url = new URL(String(fetchMock.mock.calls[0][0]), 'https://example.test')
    expect(url.searchParams.get('searchMode')).toBe('terms')
    expect(url.searchParams.get('ledgerCategory')).toBe('Essentials,Stability')
    expect(url.searchParams.get('category')).toBe('Food')
    expect(url.searchParams.get('txType')).toBe('outflow,transfer')
    expect(url.searchParams.get('reloadFilter')).toBe('needs-put-back')
    expect(url.searchParams.get('accountId')).toBe('acc-1,acc-2')
    expect(url.searchParams.get('recurringFilter')).toBe('exclude')
    expect(url.searchParams.get('wishlistFilter')).toBe('only')

    await expect(exportTransactionsCsv({})).rejects.toThrow('Export temporarily unavailable')
  })

  it('does not crash when API_BASE_URL is a relative production proxy path', async () => {
    vi.resetModules()
    vi.doMock('./client', async () => {
      const actual = await vi.importActual<typeof import('./client')>('./client')
      return {
        ...actual,
        API_BASE_URL: '/api',
        apiFetch: vi.fn(async (path: string) => {
          expect(path).toBe('/transactions/export?all=true&sort=date-desc')
          return new Response('Date\n', {
            status: 200,
            headers: { 'content-disposition': 'attachment; filename="prod.csv"' },
          })
        }),
      }
    })
    try {
      const { exportTransactionsCsv: prodExport } = await import('./transactions')
      const res = await prodExport({ sort: 'date-desc' })
      expect(res.filename).toBe('prod.csv')
    } finally {
      vi.doUnmock('./client')
      vi.resetModules()
    }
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
