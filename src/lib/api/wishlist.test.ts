import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WishlistItem } from '../../types'
import { deobfuscateAmount } from './amounts'
import { addWishlistItem, deleteWishlistItem, purchaseWishlistItem, updateWishlistItem } from './wishlist'

describe('wishlist API contract', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const reward: WishlistItem = {
    id: 7, name: 'Camera', price: 250, priority: 'High', isPurchased: false, isActive: true, createdAt: '2026-01-01T00:00:00.000Z',
  }

  it('sends what the edit was made from, with its price encoded like the new one', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({}) })
    vi.stubGlobal('fetch', fetchMock)

    await updateWishlistItem(7, { ...reward, price: 199 }, reward, 3)

    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body))
    expect(deobfuscateAmount(body.price)).toBe(199)
    expect(deobfuscateAmount(body.seen.price)).toBe(250)
    expect(body).toMatchObject({ id: 7, name: 'Camera', focusReturnsTo: 3, seen: { id: 7, name: 'Camera', isActive: true } })
  })

  it('never sends the number this device gave a reward that was not saved yet', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ...reward }) })
    vi.stubGlobal('fetch', fetchMock)
    const local = 1_798_655_685_002_818

    // Added and corrected before it was sent, then corrected again while the add was on its way.
    await addWishlistItem({ ...reward, id: local }, 'op-1')
    await updateWishlistItem(7, { ...reward, id: local, price: 199 }, { ...reward, id: local })

    const [added, edited] = fetchMock.mock.calls.map(call => JSON.parse(String(call[1].body)))
    expect(added).not.toHaveProperty('id')
    expect([edited.id, edited.seen.id]).toEqual([7, 7])
  })

  it('reads the reward a delete answers with, and copes with an answer that has none', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200, headers: { get: () => null }, json: async () => ({ ...reward, price: 250 }) })
      .mockResolvedValueOnce({ ok: true, status: 204, headers: { get: () => null }, json: async () => undefined })
    vi.stubGlobal('fetch', fetchMock)

    expect(await deleteWishlistItem(7, true)).toMatchObject({ id: 7, name: 'Camera' })
    expect(await deleteWishlistItem(7)).toBeUndefined()
    expect(fetchMock.mock.calls.map(call => String(call[0]).split('/').pop())).toEqual(['7?onlyIfOpen=true', '7'])
  })

  it('uses the compatibility wishlist purchase route and preserves claim metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => null },
      json: async () => ({
        item: { id: 7, name: 'Reward', price: 25, isPurchased: true },
        transaction: { id: 'tx-7', amount: -25, ledgerCategory: 'Rewards' },
      }),
    })
    vi.stubGlobal('fetch', fetchMock)

    await purchaseWishlistItem(7, '2026-08-15', 'tx-7', '2026-08-15T04:00:00.000Z', 'acct-rewards')

    expect(String(fetchMock.mock.calls[0][0])).toContain('/wishlist/7/purchase')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      date: '2026-08-15',
      transactionId: 'tx-7',
      postedAt: '2026-08-15T04:00:00.000Z',
      accountId: 'acct-rewards',
    })
  })
})
