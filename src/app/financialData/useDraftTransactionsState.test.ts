import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { PendingVaultDocument } from '../../types'
import { useDraftTransactionsState } from './useDraftTransactionsState'

const staged = (name: string): PendingVaultDocument => ({
  file: new File(['x'], name), taxYear: 2026, reliefCategory: 'medical', uploadKey: name,
})

describe('staged transaction documents', () => {
  beforeEach(() => localStorage.clear())

  it('adds a second edit’s files to the first’s, and returns the whole set to be stored', () => {
    const { result } = renderHook(() => useDraftTransactionsState())
    result.current.stageTransactionDocumentChanges('tx-1', { pending: [staged('a')], unlinkIds: [1] })
    const all = result.current.stageTransactionDocumentChanges('tx-1', { pending: [staged('b')], unlinkIds: [2] })

    expect(all.pending.map(document => document.uploadKey)).toEqual(['a', 'b'])
    expect(all.unlinkIds).toEqual([1, 2])
  })

  it('takes a form that opened on the staged files at its word, down to removing the last one', () => {
    const { result } = renderHook(() => useDraftTransactionsState())
    result.current.stageTransactionDocumentChanges('tx-1', { pending: [staged('a')], unlinkIds: [] })
    result.current.stageTransactionDocumentChanges('tx-1', { pending: [], unlinkIds: [], replacesStaged: true })

    expect(result.current.pendingTransactionDocumentsRef.current.has('tx-1')).toBe(false)
  })
})
