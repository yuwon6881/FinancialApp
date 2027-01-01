import { act, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { APP_CONTEXT_WILL_CHANGE_EVENT } from '../../lib/appLocation'
import { GlobalSearchHost, type GlobalSearchHostProps } from './GlobalSearchHost'

const gate = vi.hoisted(() => {
  const held = { open: () => {}, promise: Promise.resolve() }
  return held
})
vi.mock('./globalSearchPreload', () => ({
  loadGlobalSearch: () => gate.promise.then(() => import('./GlobalSearch')),
  preloadGlobalSearch: () => {},
}))

const setup = (overrides: Partial<GlobalSearchHostProps> = {}) => {
  const props: GlobalSearchHostProps = {
    isOpen: true,
    onClose: vi.fn(),
    data: {},
    recentSearches: [],
    onQueryUsed: vi.fn(),
    onOpenResult: vi.fn(),
    onSearchAllCycles: vi.fn(),
    formatAmount: String,
    maskAmounts: false,
    loadingSources: [],
    failedSources: [],
    onRetrySources: vi.fn(),
    ...overrides,
  }
  const view = render(<GlobalSearchHost {...props} />)
  return { props, view, show: (isOpen: boolean) => view.rerender(<GlobalSearchHost {...props} isOpen={isOpen} />) }
}

const loaded = () => screen.findByRole('listbox')

describe('GlobalSearchHost', () => {
  // Read ahead, so a busy machine's first import does not count against a test's wait.
  beforeAll(async () => { await import('./GlobalSearch') })
  beforeEach(() => {
    window.history.replaceState(null, '')
  })

  // First, because the module arrives once for the whole file.
  it('takes typing before search has arrived, closes on Escape meanwhile, and carries the words over', async () => {
    gate.promise = new Promise(resolve => { gate.open = resolve })
    const { props } = setup()
    const shell = screen.getByRole('dialog', { name: 'Search' })
    expect(shell.getAttribute('aria-busy')).toBe('true')
    const early = screen.getByRole('combobox', { name: 'Search query' })
    expect(document.activeElement).toBe(early)
    fireEvent.change(early, { target: { value: 'forec' } })
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)

    await act(async () => { gate.open() })
    await loaded()
    const field = screen.getByRole('combobox', { name: 'Search query' }) as HTMLInputElement
    expect(field).not.toBe(early)
    expect(field.value).toBe('forec')
    expect(document.activeElement).toBe(field)
    expect(screen.getByRole('option', { name: /^Forecast/ })).toBeTruthy()
  })

  it('mounts nothing until it is opened', () => {
    setup({ isOpen: false })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('closes on Escape wherever focus is, and on the shortcut that opened it', async () => {
    const { props } = setup()
    await loaded()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('tells the browser the shortcut was used', async () => {
    const { props } = setup()
    await loaded()
    const event = createEvent.keyDown(screen.getByRole('combobox'), { key: 'k', ctrlKey: true })
    fireEvent(screen.getByRole('combobox'), event)
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(event.defaultPrevented).toBe(true)
  })

  it('returns focus to whatever opened it', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    setup()
    await loaded()
    expect(document.activeElement).toBe(screen.getByRole('combobox'))
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(document.activeElement).toBe(trigger)
    trigger.remove()
  })

  it('leaves focus to the page a result opens, and closes once however it is told', async () => {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()
    const onOpenResult = vi.fn(() => { window.dispatchEvent(new Event(APP_CONTEXT_WILL_CHANGE_EVENT)) })
    const { props } = setup({ onOpenResult })
    await loaded()
    fireEvent.click(screen.getByRole('option', { name: /^Forecast/ }))
    expect(onOpenResult).toHaveBeenCalledTimes(1)
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(document.activeElement).not.toBe(trigger)
    trigger.remove()
  })

  it('closes when the page under it changes', async () => {
    const { props } = setup()
    await loaded()
    act(() => { window.dispatchEvent(new Event(APP_CONTEXT_WILL_CHANGE_EVENT)) })
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('closes on Back, and takes its entry off the history again when closed another way', async () => {
    const { props, show } = setup()
    await loaded()
    expect(window.history.state?.modalId).toMatch(/^modal-/)
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(props.onClose).toHaveBeenCalledTimes(1)
    show(false)
    await waitFor(() => expect(window.history.state?.modalId).toBeUndefined())
  })

  it('holds the page still while open, and starts afresh each time', async () => {
    const { show } = setup()
    await loaded()
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'bills' } })
    show(false)
    expect(document.body.style.overflow).not.toBe('hidden')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    show(true)
    await loaded()
    expect((screen.getByRole('combobox') as HTMLInputElement).value).toBe('')
  })

  it('is drawn on the body, above the page\'s own layers', async () => {
    const { view } = setup()
    await loaded()
    const scrim = screen.getByRole('dialog').parentElement!
    expect(view.container.contains(scrim)).toBe(false)
    expect(scrim.parentElement).toBe(document.body)
    expect(scrim.className).toContain('z-[250]')
  })
})
