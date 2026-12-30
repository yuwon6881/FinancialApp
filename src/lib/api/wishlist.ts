import type { Transaction, WishlistItem } from '../../types'
import type { WireWishlistItem, WireWishlistPurchaseResult } from '../apiTypes'
import { deobfuscateTransaction, deobfuscateWishlistItem, obfuscateAmount } from './amounts'
import { cachedGet, invalidateCache, jsonBody, request, requestVoid } from './client'

export function fetchWishlist(signal?: AbortSignal): Promise<WishlistItem[]> {
  return cachedGet('wishlist', async () => {
    const data = await request<WireWishlistItem[] | null>('/wishlist', {
      errorMessage: 'Failed to fetch wishlist',
    })
    return (data || []).map(deobfuscateWishlistItem)
  }, { signal, staleTime: 120_000 })
}

export async function addWishlistItem(item: Partial<WishlistItem>, clientKey?: string): Promise<WishlistItem> {
  const data = await request<WireWishlistItem>('/wishlist', {
    method: 'POST',
    // clientKey is the stable outbox op id: sending it lets the server dedupe a lost-response
    // retry to the already-created row instead of inserting a duplicate wishlist item.
    // One edited before it was ever sent carries the number this device gave it, which the server
    // refuses the whole reward for: it is far too long, and the server hands out its own.
    ...jsonBody({ ...item, id: undefined, price: obfuscateAmount(item.price ?? 0), ...(clientKey ? { clientKey } : {}) }),
    errorMessage: 'Failed to create wishlist item',
  })
  invalidateCache()
  return deobfuscateWishlistItem(data)
}

const toMutationBody = (item: Partial<WishlistItem>) => ({
  id: item.id,
  name: item.name ?? '',
  price: obfuscateAmount(item.price ?? 0),
  priority: item.priority ?? 'Medium',
  isActive: item.isActive ?? false,
})

/**
 * `seen` is the reward as it was when this edit was made. With it the server keeps what another
 * device changed since. `focusReturnsTo` is for the Undo of an edit that moved the focus here.
 */
export async function updateWishlistItem(id: number, item: WishlistItem, seen?: WishlistItem, focusReturnsTo?: number): Promise<void> {
  await requestVoid(`/wishlist/${id}`, {
    method: 'PUT',
    ...jsonBody({
      ...toMutationBody({ ...item, id }),
      ...(seen ? { seen: toMutationBody({ ...seen, id }) } : {}),
      ...(focusReturnsTo === undefined ? {} : { focusReturnsTo }),
    }),
    errorMessage: 'Failed to update wishlist item',
  })
  invalidateCache()
}

/**
 * Answers with the reward as the server held it, or nothing when it was already gone. `onlyIfOpen`
 * keeps one that was claimed on another device since, because its ledger entry would go with it.
 */
export async function deleteWishlistItem(id: number, onlyIfOpen = false): Promise<WishlistItem | undefined> {
  const deleted = await request<WireWishlistItem | undefined>(`/wishlist/${id}${onlyIfOpen ? '?onlyIfOpen=true' : ''}`, {
    method: 'DELETE',
    errorMessage: 'Failed to delete wishlist item',
  })
  invalidateCache()
  return deleted ? deobfuscateWishlistItem(deleted) : undefined
}

export async function purchaseWishlistItem(id: number, date?: string, transactionId?: string, postedAt?: string, accountId?: string): Promise<{ item: WishlistItem; transaction: Transaction }> {
  const data = await request<WireWishlistPurchaseResult>(`/wishlist/${id}/purchase`, {
    method: 'POST',
    ...jsonBody({ date, transactionId, postedAt, accountId }),
    errorMessage: 'Failed to purchase wishlist item',
  })
  invalidateCache()
  return {
    item: deobfuscateWishlistItem(data.item),
    transaction: deobfuscateTransaction(data.transaction),
  }
}

export type WishlistUnpurchaseResult = WishlistItem & { undoTransaction?: Transaction }

export async function unpurchaseWishlistItem(id: number): Promise<WishlistUnpurchaseResult> {
  const data = await request<WireWishlistItem>(`/wishlist/${id}/purchase`, {
    method: 'DELETE',
    errorMessage: 'Failed to undo wishlist purchase',
  })
  invalidateCache()
  return {
    ...deobfuscateWishlistItem(data),
    ...(data.undoTransaction ? { undoTransaction: deobfuscateTransaction(data.undoTransaction) } : {}),
  }
}
