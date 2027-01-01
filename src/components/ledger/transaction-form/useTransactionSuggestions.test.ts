import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getSelectableCategoryNames, useTransactionSuggestions } from './useTransactionSuggestions'
import { suggestTransactionCategories, suggestTransactionNotes } from '../../../lib/api'

vi.mock('../../../lib/api', () => ({ suggestTransactionNotes: vi.fn(), suggestTransactionCategories: vi.fn() }))

describe('transaction category suggestion selection', () => {
  const categories = [
    { name: 'Food' },
    { name: 'Transport' },
    { name: 'Transfer' },
    { name: 'Adjustment' },
    { name: 'Archived', isPendingDelete: true },
  ]

  it('only sends normal selectable categories for ranking', () => {
    expect(getSelectableCategoryNames(categories)).toEqual(['Food', 'Transport'])
  })

  it('closes notes when switching type and ignores a late response after switching back', async () => {
    let resolve!: (value: { note: string; reason: string }[]) => void
    vi.mocked(suggestTransactionNotes).mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const options = { categories, editingTxId: null, showAddForm: true, activeSuggestionEntries: [], category: 'Food', ledgerCategory: 'Essentials' }
    const { result, rerender } = renderHook(({ txType }: { txType: 'outflow' | 'transfer' }) => useTransactionSuggestions({ ...options, txType }), { initialProps: { txType: 'outflow' } })
    let pending!: Promise<void>
    act(() => { pending = result.current.requestNoteSuggestions('Coffee') })
    expect(result.current.showNoteSuggestions).toBe(true)
    rerender({ txType: 'transfer' })
    expect(result.current.showNoteSuggestions).toBe(false)
    expect(result.current.isSuggestingNote).toBe(false)
    rerender({ txType: 'outflow' })
    await act(async () => { resolve([{ note: 'Coffee house', reason: 'Cleaner' }]); await pending })
    expect(result.current.noteSuggestions).toEqual([])
    expect(result.current.showNoteSuggestions).toBe(false)
  })

  it('deduplicates repeated category suggestion requests (e.g. AI note accept followed by blur) and skips history-autocompleted descriptions', async () => {
    vi.mocked(suggestTransactionCategories).mockReset()
    vi.mocked(suggestTransactionCategories).mockResolvedValue([{ category: 'Food', confidence: 0.92 }])
    const options = { categories, editingTxId: null, showAddForm: true, txType: 'outflow' as const, activeSuggestionEntries: [], category: '', ledgerCategory: '' }
    const { result } = renderHook(() => useTransactionSuggestions(options))

    await act(async () => {
      await result.current.requestCategorySuggestions('GrabFood Lunch', null)
    })
    await act(async () => {
      await result.current.requestCategorySuggestions('GrabFood Lunch ', null)
    })

    expect(suggestTransactionCategories).toHaveBeenCalledTimes(1)
    expect(suggestTransactionCategories).toHaveBeenCalledWith(
      { description: 'GrabFood Lunch', txType: 'outflow', categories: ['Food', 'Transport'] },
      expect.any(AbortSignal),
    )
    expect(result.current.categorySuggestions).toEqual([{ category: 'Food', confidence: 0.92 }])

    await act(async () => {
      await result.current.requestCategorySuggestions('Coffee Bean', 'Coffee Bean')
    })
    expect(suggestTransactionCategories).toHaveBeenCalledTimes(1)
  })

  it('asks for a category only while one is missing and the server can be reached', async () => {
    vi.mocked(suggestTransactionCategories).mockReset()
    vi.mocked(suggestTransactionCategories).mockResolvedValue([{ category: 'Food', confidence: 0.92 }])
    const options = { categories, editingTxId: null, showAddForm: true, txType: 'outflow' as const, activeSuggestionEntries: [], ledgerCategory: '' }
    const { result, rerender } = renderHook(({ category }) => useTransactionSuggestions({ ...options, category }), { initialProps: { category: 'Food' } })

    await act(async () => { await result.current.requestCategorySuggestions('GrabFood Lunch', null) })
    expect(suggestTransactionCategories).not.toHaveBeenCalled()

    rerender({ category: '' })
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await act(async () => { await result.current.requestCategorySuggestions('GrabFood Lunch', null) })
    expect(suggestTransactionCategories).not.toHaveBeenCalled()
    expect(result.current.categorySuggestionUnavailable).toBe(false)

    online.mockRestore()
    await act(async () => { await result.current.requestCategorySuggestions('GrabFood Lunch', null) })
    expect(suggestTransactionCategories).toHaveBeenCalledTimes(1)
  })

  it('leaves the automatic note clean-up out while offline, and lets the AI button say why it cannot help', async () => {
    vi.mocked(suggestTransactionNotes).mockReset()
    vi.mocked(suggestTransactionNotes).mockRejectedValue(new Error('offline'))
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const options = { categories, editingTxId: null, showAddForm: true, txType: 'outflow' as const, activeSuggestionEntries: [], category: '', ledgerCategory: '' }
    const { result } = renderHook(() => useTransactionSuggestions(options))

    await act(async () => { await result.current.requestNoteSuggestions('Coffee', { auto: true }) })
    expect(suggestTransactionNotes).not.toHaveBeenCalled()

    await act(async () => { await result.current.requestNoteSuggestions('Coffee') })
    expect(result.current.noteSuggestionUnavailable).toBe(true)
    online.mockRestore()
  })
})
