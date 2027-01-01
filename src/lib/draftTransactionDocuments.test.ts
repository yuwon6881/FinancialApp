import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearDraftTransactionDocuments,
  deleteManyDraftTransactionDocumentChanges,
  listAwaitingTransactionDocumentChanges,
  loadDraftTransactionDocumentChanges,
  loadManyDraftTransactionDocumentChanges,
  mergeTransactionDocumentChanges,
  saveDraftTransactionDocumentChanges,
} from './draftTransactionDocuments'

type StoredRecord = { key: string; [key: string]: unknown }

function createIndexedDbDouble(): IDBFactory {
  const records = new Map<string, StoredRecord>()
  const stores = new Set<string>()

  const request = <T>(result: T): IDBRequest<T> => {
    const pending = {} as IDBRequest<T>
    queueMicrotask(() => pending.onsuccess?.(new Event('success') as Event))
    Object.defineProperty(pending, 'result', { value: result, configurable: true })
    return pending
  }

  const open = {} as IDBOpenDBRequest
  const database = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      stores.add(name)
      return {
        indexNames: { contains: () => false },
        createIndex: () => undefined,
      } as unknown as IDBObjectStore
    },
    transaction: () => {
      const transaction = {
        oncomplete: null as ((event: Event) => void) | null,
        onerror: null as ((event: Event) => void) | null,
        onabort: null as ((event: Event) => void) | null,
        objectStore: () => {
          return ({
          put: (value: StoredRecord) => {
            records.set(value.key, value)
            const result = request(value)
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete') as Event))
            return result
          },
          get: (key: string) => {
            const result = request(records.get(key))
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete') as Event))
            return result
          },
          index: () => ({
            getAll: (owner: string) => {
              const result = request([...records.values()].filter(record => record.owner === owner))
              queueMicrotask(() => transaction.oncomplete?.(new Event('complete') as Event))
              return result
            },
          }),
          delete: (key: string) => {
            records.delete(key)
            const result = request(undefined)
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete') as Event))
            return result
          },
          clear: () => {
            records.clear()
            const result = request(undefined)
            queueMicrotask(() => transaction.oncomplete?.(new Event('complete') as Event))
            return result
          },
          }) as unknown as IDBObjectStore
        },
      }
      return transaction as unknown as IDBTransaction
    },
    close: () => undefined,
  } as unknown as IDBDatabase

  return {
    open: () => {
      queueMicrotask(() => {
        Object.defineProperty(open, 'result', { value: database, configurable: true })
        if (stores.size === 0) open.onupgradeneeded?.(new Event('upgradeneeded') as IDBVersionChangeEvent)
        open.onsuccess?.(new Event('success') as Event)
      })
      return open
    },
  } as unknown as IDBFactory
}

describe('draft transaction document storage', () => {
  const originalIndexedDb = globalThis.indexedDB

  beforeEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: createIndexedDbDouble(),
    })
  })

  afterEach(async () => {
    await clearDraftTransactionDocuments()
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: originalIndexedDb,
    })
  })

  it('does not hydrate a draft document from another account', async () => {
    const changes = {
      pending: [{
        file: new File(['receipt'], 'receipt.pdf', { type: 'application/pdf' }),
        taxYear: 2026,
        reliefCategory: 'Medical',
      }],
      unlinkIds: [7],
    }

    await saveDraftTransactionDocumentChanges('account-a', 'draft-1', changes)

    expect(await loadDraftTransactionDocumentChanges('account-b', 'draft-1')).toEqual({
      pending: [],
      unlinkIds: [],
    })
    const restored = await loadDraftTransactionDocumentChanges('account-a', 'draft-1')
    expect(restored.unlinkIds).toEqual([7])
    expect(restored.pending[0].file.name).toBe('receipt.pdf')
  })

  const staged = (name: string, uploadKey: string) => ({
    file: new File(['receipt'], name, { type: 'application/pdf' }), taxYear: 2026, reliefCategory: 'medical', uploadKey,
  })

  it('lists only files whose transaction is already saved, for this account', async () => {
    const changes = { pending: [{ ...staged('a.pdf', 'key-a'), refusedReason: 'Storage quota exceeded.' }], unlinkIds: [] }
    await saveDraftTransactionDocumentChanges('sam', 'saved', changes, { awaitingUpload: true })
    await saveDraftTransactionDocumentChanges('sam', 'draft', changes)
    await saveDraftTransactionDocumentChanges('kim', 'other', changes, { awaitingUpload: true })

    const waiting = await listAwaitingTransactionDocumentChanges('sam')

    expect(waiting.map(item => item.targetId)).toEqual(['saved'])
    expect(waiting[0].changes.pending[0]).toMatchObject({ uploadKey: 'key-a', refusedReason: 'Storage quota exceeded.' })
  })

  it('merges two sets of staged files without repeating or dropping one', () => {
    const merged = mergeTransactionDocumentChanges(
      { pending: [staged('a.pdf', 'key-a'), staged('b.pdf', 'key-b')], unlinkIds: [1] },
      { pending: [staged('b2.pdf', 'key-b'), staged('c.pdf', 'key-c')], unlinkIds: [1, 2] },
    )
    expect(merged.pending.map(document => document.file.name)).toEqual(['a.pdf', 'b2.pdf', 'c.pdf'])
    expect(merged.unlinkIds).toEqual([1, 2])
  })

  it('reads and clears a whole queue of drafts over one connection each time', async () => {
    await saveDraftTransactionDocumentChanges('sam', 'draft-1', { pending: [staged('a.pdf', 'key-a')], unlinkIds: [] })
    await saveDraftTransactionDocumentChanges('kim', 'draft-2', { pending: [staged('b.pdf', 'key-b')], unlinkIds: [] })
    const open = vi.spyOn(globalThis.indexedDB, 'open')

    const changes = await loadManyDraftTransactionDocumentChanges('sam', ['draft-1', 'draft-2', 'draft-3'])

    expect(open).toHaveBeenCalledTimes(1)
    expect(changes.get('draft-1')?.pending.map(document => document.file.name)).toEqual(['a.pdf'])
    // Another account's file under the same draft id stays out of reach.
    expect(changes.get('draft-2')).toEqual({ pending: [], unlinkIds: [] })
    expect(changes.get('draft-3')).toEqual({ pending: [], unlinkIds: [] })

    await deleteManyDraftTransactionDocumentChanges('sam', ['draft-1', 'draft-2'])
    expect(open).toHaveBeenCalledTimes(2)
    expect((await loadDraftTransactionDocumentChanges('sam', 'draft-1')).pending).toEqual([])
    expect((await loadDraftTransactionDocumentChanges('kim', 'draft-2')).pending).toHaveLength(1)
  })
})
