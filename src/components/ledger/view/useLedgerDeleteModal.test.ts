import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Transaction, VaultDocument } from '../../../types'
import { useLedgerDeleteModal } from './useLedgerDeleteModal'

const listAllDocumentsForTransaction = vi.hoisted(() => vi.fn<(id: string) => Promise<VaultDocument[]>>())
vi.mock('../../../lib/api/documents', () => ({ listAllDocumentsForTransaction }))

const row = (id: string): Transaction => ({
  id, date: '2026-07-29', description: id, category: 'Food', ledgerCategory: 'Essentials', amount: -10,
})
const document = (id: number) => ({ id }) as VaultDocument

describe('useLedgerDeleteModal', () => {
  beforeEach(() => listAllDocumentsForTransaction.mockReset())

  it('deletes at once while the document check is still running, and keeps the documents', async () => {
    let answer!: (documents: VaultDocument[]) => void
    listAllDocumentsForTransaction.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
    const onDeleteTransaction = vi.fn()
    const { result } = renderHook(() => useLedgerDeleteModal({ hideSensitive: false, onDeleteTransaction }))

    act(() => result.current.handleDeleteClick(row('lunch')))
    expect(result.current.areAttachedDocumentsLoading).toBe(true)
    await act(() => result.current.handleConfirmDelete())

    expect(onDeleteTransaction).toHaveBeenCalledWith('lunch', row('lunch'), undefined)
    expect(result.current.showDeleteModal).toBe(false)

    // The answer arrives behind the next row's: it must not offer that row another entry's files.
    listAllDocumentsForTransaction.mockResolvedValueOnce([])
    act(() => result.current.handleDeleteClick(row('dinner')))
    await act(async () => { answer([document(7)]) })
    await waitFor(() => expect(result.current.areAttachedDocumentsLoading).toBe(false))
    expect(result.current.attachedDocumentIds).toEqual([])
  })

  it('still deletes the documents that were ticked', async () => {
    listAllDocumentsForTransaction.mockResolvedValueOnce([document(7), document(8)])
    const onDeleteTransaction = vi.fn()
    const { result } = renderHook(() => useLedgerDeleteModal({ hideSensitive: false, onDeleteTransaction }))

    act(() => result.current.handleDeleteClick(row('lunch')))
    await waitFor(() => expect(result.current.attachedDocumentIds).toEqual([7, 8]))
    act(() => result.current.setAlsoDeleteDocuments(true))
    await act(() => result.current.handleConfirmDelete())

    expect(onDeleteTransaction).toHaveBeenCalledWith('lunch', row('lunch'), [7, 8])
  })
})
