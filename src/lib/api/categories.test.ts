import { afterEach, describe, expect, it, vi } from 'vitest'
import { addCategory, fetchCategories, fetchCategoryUsage } from './categories'
import { deobfuscateAmount } from './amounts'
import { invalidateCache } from './client'

describe('categories API', () => {
  afterEach(() => {
    invalidateCache()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('treats an empty successful category response as an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
      headers: { get: () => null },
    }))

    await expect(fetchCategories()).resolves.toEqual([])
  })

  it('requests compact usage counts for an inclusive date range', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => [{ categoryKey: 'food', count: 501 }],
    })
    vi.stubGlobal('fetch', fetchMock)

    await expect(fetchCategoryUsage('2026-07-01', '2026-07-31')).resolves.toEqual([
      { categoryKey: 'food', count: 501 },
    ])
    expect(String(fetchMock.mock.calls[0][0])).toContain('/categories/usage?startDate=2026-07-01&endDate=2026-07-31')
  })

  it('sends a restored limit obfuscated so the server reopens its guide', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      headers: { get: () => null },
      json: async () => ({ id: 'coffee', name: 'Coffee', type: 'outflow', cycleLimit: null }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await addCategory({ id: 'coffee', name: 'Coffee', type: 'outflow', cycleLimit: 150 })

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(typeof body.cycleLimit).toBe('string')
    expect(deobfuscateAmount(body.cycleLimit)).toBe(150)
  })
})
