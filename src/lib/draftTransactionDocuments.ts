import type { PendingVaultDocument, TransactionDocumentChanges } from '../types'
import { DRAFT_DOCUMENTS_STORE, requestResult, withStore } from './localFileStore'

interface StoredPendingDocument {
  id: string
  blob: Blob
  name: string
  type: string
  lastModified: number
  taxYear: number
  reliefCategory: string
  amount?: number
  amountCurrency?: 'MYR' | 'OTHER'
  refusedReason?: string
}

interface StoredTransactionDocumentChanges {
  key: string
  owner: string
  targetId: string
  pending: StoredPendingDocument[]
  unlinkIds: number[]
  updatedAt: number
  /** The transaction itself is on the server and only these are left, so they can be sent any time. */
  awaitingUpload?: boolean
}

const recordKey = (owner: string, targetId: string) => `${owner}\u0000${targetId}`

const withDocumentStore = <T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => Promise<T>) =>
  withStore(DRAFT_DOCUMENTS_STORE, mode, action)

function toStoredDocument(document: PendingVaultDocument, index: number): StoredPendingDocument {
  return {
    id: document.uploadKey ?? `${Date.now()}-${index}-${Math.random().toString(36).slice(2, 9)}`,
    blob: document.file,
    name: document.file.name,
    type: document.file.type,
    lastModified: document.file.lastModified,
    taxYear: document.taxYear,
    reliefCategory: document.reliefCategory,
    amount: document.amount,
    amountCurrency: document.amountCurrency,
    refusedReason: document.refusedReason,
  }
}

function fromStoredDocument(document: StoredPendingDocument): PendingVaultDocument {
  return {
    file: new File([document.blob], document.name, {
      type: document.type || document.blob.type,
      lastModified: document.lastModified,
    }),
    taxYear: document.taxYear,
    reliefCategory: document.reliefCategory,
    amount: document.amount,
    amountCurrency: document.amountCurrency,
    // Stored since the first version, so files staged before uploads carried a key have one too.
    uploadKey: document.id,
    ...(document.refusedReason ? { refusedReason: document.refusedReason } : {}),
  }
}

/** Everything in either set, each file once. The later one wins where both hold the same file. */
export function mergeTransactionDocumentChanges(
  earlier: TransactionDocumentChanges,
  later: TransactionDocumentChanges,
): TransactionDocumentChanges {
  const laterKeys = new Set(later.pending.map(document => document.uploadKey))
  return {
    pending: [...earlier.pending.filter(document => !document.uploadKey || !laterKeys.has(document.uploadKey)), ...later.pending],
    unlinkIds: [...new Set([...earlier.unlinkIds, ...later.unlinkIds])],
  }
}

const isEmpty = (changes: TransactionDocumentChanges) => changes.pending.length === 0 && changes.unlinkIds.length === 0

/**
 * Records what is left of a set being sent, in memory and on the device. `own` is the set the upload
 * started with and `left` what it still holds.
 *
 * The person can attach something else while that upload is running. It belongs to the edit they have
 * just queued, and must not be cleared along with the files sent here.
 */
export async function keepSentTransactionDocumentChanges(
  memory: Map<string, TransactionDocumentChanges>,
  owner: string | undefined,
  targetId: string,
  own: TransactionDocumentChanges,
  left: TransactionDocumentChanges | null,
): Promise<void> {
  const current = memory.get(targetId)
  const known = new Set<unknown>([...own.pending, ...left?.pending ?? []].flatMap(document =>
    document.uploadKey ? [document.file, document.uploadKey] : [document.file]))
  const remaining = {
    pending: [
      ...left?.pending ?? [],
      ...current?.pending.filter(document => !known.has(document.file) && !known.has(document.uploadKey)) ?? [],
    ],
    unlinkIds: [...left?.unlinkIds ?? [], ...current?.unlinkIds.filter(id => !own.unlinkIds.includes(id)) ?? []],
  }
  if (isEmpty(remaining)) memory.delete(targetId)
  else memory.set(targetId, remaining)
  if (!owner) return
  try {
    await saveDraftTransactionDocumentChanges(owner, targetId, remaining, { awaitingUpload: true })
  } catch {
    // The copy in memory is still good for this session, and a leftover record carries its upload
    // keys, so sending it again files nothing twice.
  }
}

/** Stores what an edit of a saved transaction staged, together with anything the form had not seen. */
export async function storeEditedTransactionDocumentChanges(
  memory: Map<string, TransactionDocumentChanges>,
  owner: string,
  targetId: string,
  staged: TransactionDocumentChanges,
  replacesStaged: boolean | undefined,
): Promise<void> {
  // An empty set clears the stored copy, which is how removing the last waiting file sticks.
  const all = replacesStaged
    ? staged
    // After a restart the device holds more than memory does.
    : mergeTransactionDocumentChanges(await loadDraftTransactionDocumentChanges(owner, targetId), staged)
  if (memory.get(targetId) === staged) memory.set(targetId, all)
  await saveDraftTransactionDocumentChanges(owner, targetId, all)
}

export async function saveDraftTransactionDocumentChanges(
  owner: string,
  targetId: string,
  changes: TransactionDocumentChanges,
  options: { awaitingUpload?: boolean } = {},
): Promise<void> {
  if (!owner || !targetId) throw new Error('Draft file storage needs an active account and draft.')
  if (isEmpty(changes)) {
    await deleteDraftTransactionDocumentChanges(owner, targetId)
    return
  }

  const record: StoredTransactionDocumentChanges = {
    key: recordKey(owner, targetId),
    owner,
    targetId,
    pending: changes.pending.map(toStoredDocument),
    unlinkIds: [...new Set(changes.unlinkIds)],
    updatedAt: Date.now(),
    ...(options.awaitingUpload ? { awaitingUpload: true } : {}),
  }
  await withDocumentStore('readwrite', async store => {
    await requestResult(store.put(record))
  })
}

export async function loadDraftTransactionDocumentChanges(
  owner: string,
  targetId: string,
): Promise<TransactionDocumentChanges> {
  if (!owner || !targetId || !globalThis.indexedDB) return { pending: [], unlinkIds: [] }
  const record = await withDocumentStore('readonly', store =>
    requestResult(store.get(recordKey(owner, targetId))) as Promise<StoredTransactionDocumentChanges | undefined>)
  return record
    ? { pending: record.pending.map(fromStoredDocument), unlinkIds: [...record.unlinkIds] }
    : { pending: [], unlinkIds: [] }
}

/**
 * The same for a whole queue of drafts, over one connection. Opening the database is the slow part,
 * and asking draft by draft opened it once for each, most of which hold no file at all.
 */
export async function loadManyDraftTransactionDocumentChanges(
  owner: string,
  targetIds: readonly string[],
): Promise<Map<string, TransactionDocumentChanges>> {
  const noChanges = (): TransactionDocumentChanges => ({ pending: [], unlinkIds: [] })
  if (!owner || targetIds.length === 0 || !globalThis.indexedDB) {
    return new Map(targetIds.map(targetId => [targetId, noChanges()]))
  }
  const records = await withDocumentStore('readonly', store => Promise.all(targetIds.map(targetId =>
    requestResult(store.get(recordKey(owner, targetId))) as Promise<StoredTransactionDocumentChanges | undefined>)))
  return new Map(targetIds.map((targetId, index) => {
    const record = records[index]
    return [targetId, record
      ? { pending: record.pending.map(fromStoredDocument), unlinkIds: [...record.unlinkIds] }
      : noChanges()]
  }))
}

/**
 * Documents left over from transactions that are already saved. A draft, or a transaction still
 * waiting in the outbox, is not listed: sending its files first would file them under nothing.
 */
export async function listAwaitingTransactionDocumentChanges(
  owner: string,
): Promise<{ targetId: string; changes: TransactionDocumentChanges }[]> {
  if (!owner || !globalThis.indexedDB) return []
  const records = await withDocumentStore('readonly', store =>
    requestResult(store.index('owner').getAll(owner)) as Promise<StoredTransactionDocumentChanges[]>)
  return records
    .filter(record => record.awaitingUpload)
    .map(record => ({
      targetId: record.targetId,
      changes: { pending: record.pending.map(fromStoredDocument), unlinkIds: [...record.unlinkIds] },
    }))
}

export async function deleteDraftTransactionDocumentChanges(owner: string, targetId: string): Promise<void> {
  if (!owner || !targetId || !globalThis.indexedDB) return
  await withDocumentStore('readwrite', async store => {
    await requestResult(store.delete(recordKey(owner, targetId)))
  })
}

export async function deleteManyDraftTransactionDocumentChanges(owner: string, targetIds: readonly string[]): Promise<void> {
  if (!owner || targetIds.length === 0 || !globalThis.indexedDB) return
  await withDocumentStore('readwrite', async store => {
    await Promise.all(targetIds.map(targetId => requestResult(store.delete(recordKey(owner, targetId)))))
  })
}

export async function clearDraftTransactionDocuments(): Promise<void> {
  if (!globalThis.indexedDB) return
  await withDocumentStore('readwrite', async store => {
    await requestResult(store.clear())
  })
}
