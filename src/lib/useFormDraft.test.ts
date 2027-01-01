import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupModalDraftsOnLogout, clearAllModalDrafts, clearModalDraft, getModalDraft, restoreModalDraftsOnLogin, setModalDraft } from './modalDrafts'
import { useFormDraft } from './useFormDraft'

describe('useFormDraft', () => {
  beforeEach(() => {
    clearAllModalDrafts()
  })
  afterEach(() => {
    clearAllModalDrafts()
  })

  it('restores a saved draft by default', () => {
    setModalDraft('test-modal', { value: 'saved' })
    const onRestore = vi.fn()

    renderHook(() => useFormDraft('test-modal', false, { value: '' }, onRestore))

    expect(onRestore).toHaveBeenCalledWith({ value: 'saved' })
  })

  it('can retain a draft without reopening the sheet on mount', () => {
    setModalDraft('test-modal', { value: 'saved' })
    const onRestore = vi.fn()

    renderHook(() => useFormDraft(
      'test-modal',
      false,
      { value: '' },
      onRestore,
      { restoreOnMount: false },
    ))

    expect(onRestore).not.toHaveBeenCalled()
  })
})

describe('keeping what is typed', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    clearAllModalDrafts()
  })
  afterEach(() => {
    clearAllModalDrafts()
    localStorage.clear()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  const stored = () => JSON.parse(localStorage.getItem('modal_drafts') ?? '{}') as Record<string, unknown>
  const openForm = (description: string) => renderHook(
    ({ text, open }: { text: string; open: boolean }) => useFormDraft('add', open, { description: text }, vi.fn(), { restoreOnMount: false }),
    { initialProps: { text: description, open: true } },
  )

  it('writes a burst of typing once, and lets every reader see it meanwhile', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { rerender } = openForm('')
    for (const text of ['L', 'Lu', 'Lun', 'Lunc', 'Lunch']) rerender({ text, open: true })

    expect(setItem).not.toHaveBeenCalled()
    expect(getModalDraft('add')).toEqual({ description: 'Lunch' })

    vi.advanceTimersByTime(300)
    expect(setItem).toHaveBeenCalledTimes(1)
    expect(stored()).toEqual({ add: { description: 'Lunch' } })
  })

  it('does not put the write off for as long as the typing lasts', () => {
    const { rerender } = openForm('')
    for (const text of ['L', 'Lu', 'Lun']) {
      vi.advanceTimersByTime(150)
      rerender({ text, open: true })
    }

    expect(stored()).toEqual({ add: { description: 'L' } })
  })

  it('writes nothing when the form is drawn again with the same values', () => {
    const { rerender } = openForm('Lunch')
    vi.advanceTimersByTime(300)
    const setItem = vi.spyOn(Storage.prototype, 'setItem')

    rerender({ text: 'Lunch', open: true })
    vi.advanceTimersByTime(1_000)

    expect(setItem).not.toHaveBeenCalled()
  })

  it.each([
    ['the form is torn down', (unmount: () => void) => unmount()],
    ['the page is left', () => { window.dispatchEvent(new Event('pagehide')) }],
    ['the app goes to the background', () => {
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    }],
  ])('writes the last characters at once when %s', (_when, leave) => {
    const { rerender, unmount } = openForm('Lunc')
    rerender({ text: 'Lunch', open: true })

    leave(unmount)

    expect(stored()).toEqual({ add: { description: 'Lunch' } })
  })

  it('never writes a form back after it was saved or discarded', () => {
    const { result, unmount } = openForm('Lunch')

    result.current.clearDraft()
    unmount()
    vi.advanceTimersByTime(1_000)

    expect(getModalDraft('add')).toBeUndefined()
    expect(stored()).toEqual({})
  })

  it('takes unwritten characters along when the session ends', () => {
    setModalDraft('add', { description: 'Lunch' })

    backupModalDraftsOnLogout('alex')
    clearAllModalDrafts()
    vi.advanceTimersByTime(1_000)
    expect(getModalDraft('add')).toBeUndefined()

    restoreModalDraftsOnLogin('alex')
    expect(getModalDraft('add')).toEqual({ description: 'Lunch' })
  })

  it('keeps the form working when the device has no room left', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })
    const { rerender } = openForm('Lunc')

    expect(() => {
      rerender({ text: 'Lunch', open: true })
      vi.advanceTimersByTime(300)
    }).not.toThrow()
    expect(getModalDraft('add')).toEqual({ description: 'Lunch' })
    expect(() => clearModalDraft('add')).not.toThrow()
  })
})
