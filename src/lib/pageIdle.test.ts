import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isDialogInUse, onceDialogsClose, trackPageEdits, whenPageIdle } from './pageIdle'

const setActivation = (hasBeenActive: boolean) =>
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive } })

const setVisibility = (value: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('onceDialogsClose', () => {
  const addDialog = (attributes = '') => {
    document.body.insertAdjacentHTML('beforeend', `<div aria-modal="true" ${attributes}></div>`)
    return document.body.lastElementChild!
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('runs once, after the last of several dialogs has gone', () => {
    const [first, second] = [addDialog(), addDialog()]
    const callback = vi.fn()
    onceDialogsClose(callback)
    first.remove()
    vi.advanceTimersByTime(5_000)
    expect(callback).not.toHaveBeenCalled()
    second.remove()
    vi.advanceTimersByTime(5_000)
    expect(callback).toHaveBeenCalledOnce()
  })

  it('can be cancelled', () => {
    const dialog = addDialog()
    const callback = vi.fn()
    onceDialogsClose(callback)()
    dialog.remove()
    vi.advanceTimersByTime(5_000)
    expect(callback).not.toHaveBeenCalled()
  })

  it('does not count the lock screen', () => {
    addDialog('data-lock-screen')
    expect(isDialogInUse()).toBe(false)
    addDialog()
    expect(isDialogInUse()).toBe(true)
  })
})

describe('whenPageIdle', () => {
  let cancel: () => void = () => undefined

  beforeEach(() => {
    trackPageEdits()
    window.history.replaceState({}, '', '/activity')
    setActivation(true)
    setVisibility('visible')
  })

  afterEach(() => {
    cancel()
    document.body.innerHTML = ''
    window.history.replaceState({}, '', '/')
    setVisibility('visible')
    Reflect.deleteProperty(navigator, 'userActivation')
  })

  it('runs at once on a page nobody has touched yet', () => {
    setActivation(false)
    const callback = vi.fn()
    cancel = whenPageIdle(callback)
    expect(callback).toHaveBeenCalledOnce()
  })

  it('waits for the page to leave the screen once it is in use, and runs only once', () => {
    const callback = vi.fn()
    cancel = whenPageIdle(callback)
    expect(callback).not.toHaveBeenCalled()

    setVisibility('hidden')
    setVisibility('visible')
    setVisibility('hidden')
    expect(callback).toHaveBeenCalledOnce()
  })

  it('never runs behind an open dialog, even while hidden', () => {
    document.body.innerHTML = '<div role="dialog" aria-modal="true"><input></div>'
    const callback = vi.fn()
    cancel = whenPageIdle(callback)
    document.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }))
    setVisibility('hidden')
    expect(callback).not.toHaveBeenCalled()

    // What was typed belonged to the dialog, so closing it leaves nothing to lose.
    setVisibility('visible')
    document.body.innerHTML = ''
    setVisibility('hidden')
    expect(callback).toHaveBeenCalledOnce()
  })

  it.each([
    ['typed text', '<input>', 'input'],
    ['a file being picked', '<input type="file">', 'click'],
  ])('keeps a page with %s until the user moves to another page', (_label, html, event) => {
    document.body.innerHTML = html
    document.querySelector('input')!.dispatchEvent(new Event(event, { bubbles: true }))
    const callback = vi.fn()
    cancel = whenPageIdle(callback)
    setVisibility('hidden')
    expect(callback).not.toHaveBeenCalled()

    window.history.replaceState({}, '', '/plan')
    setVisibility('visible')
    setVisibility('hidden')
    expect(callback).toHaveBeenCalledOnce()
  })

  it('does not run after it is cancelled', () => {
    const callback = vi.fn()
    whenPageIdle(callback)()
    setVisibility('hidden')
    expect(callback).not.toHaveBeenCalled()
  })
})
