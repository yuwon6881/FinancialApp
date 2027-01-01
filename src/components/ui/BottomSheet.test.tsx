import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { domMax, LazyMotion } from 'framer-motion'
import { BottomSheet } from './BottomSheet'
import { Button } from './Button'
import { ModalActions } from './ModalActions'
import { APP_CONTEXT_WILL_CHANGE_EVENT } from '../../lib/appLocation'
import { createRef } from 'react'
import { InfoHint } from './InfoHint'

describe('BottomSheet HCI contract', () => {
  it('names and describes the dialog, traps focus, closes on Escape, and restores focus', async () => {
    const onClose = vi.fn()
    const trigger = document.createElement('button')
    trigger.textContent = 'Open'
    document.body.appendChild(trigger)
    trigger.focus()

    const { rerender } = render(
      <BottomSheet
        isOpen
        title="Edit record"
        description="Changes affect future records."
        onClose={onClose}
        footer={(
          <ModalActions>
            <Button variant="secondary">Cancel</Button>
            <Button>Save</Button>
          </ModalActions>
        )}
      >
        <Button>First action</Button>
      </BottomSheet>,
    )

    const dialog = screen.getByRole('dialog', { name: 'Edit record' })
    expect(dialog.getAttribute('aria-describedby')).toBeTruthy()
    expect(screen.getByText('Changes affect future records.')).not.toBeNull()
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))

    const actions = within(dialog).getAllByRole('button')
    actions.forEach(action => {
      Object.defineProperty(action, 'offsetWidth', { configurable: true, value: 10 })
    })
    const last = actions.at(-1) as HTMLButtonElement
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(actions[0])

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(
      <BottomSheet isOpen={false} title="Edit record" description="Changes affect future records." onClose={onClose}>
        <Button>First action</Button>
      </BottomSheet>,
    )
    await waitFor(() => expect(document.activeElement).toBe(trigger))
    trigger.remove()
  })

  it('allows only the top sheet in a stack to consume Escape', () => {
    const closeLower = vi.fn()
    const closeUpper = vi.fn()
    const { rerender } = render(
      <>
        <BottomSheet isOpen title="Lower sheet" onClose={closeLower}><Button>Lower action</Button></BottomSheet>
        <BottomSheet isOpen title="Upper sheet" onClose={closeUpper}><Button>Upper action</Button></BottomSheet>
      </>,
    )

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeUpper).toHaveBeenCalledTimes(1)
    expect(closeLower).not.toHaveBeenCalled()

    rerender(
      <>
        <BottomSheet isOpen title="Lower sheet" onClose={closeLower}><Button>Lower action</Button></BottomSheet>
        <BottomSheet isOpen={false} title="Upper sheet" onClose={closeUpper}><Button>Upper action</Button></BottomSheet>
      </>,
    )
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(closeLower).toHaveBeenCalledTimes(1)
  })

  it('uses an explicit accessible name when supplied', () => {
    render(
      <BottomSheet isOpen title="Internal title" ariaLabel="Public title" onClose={vi.fn()}>
        <Button>First action</Button>
      </BottomSheet>,
    )

    expect(screen.getByRole('dialog', { name: 'Public title' })).toBeTruthy()
    expect(screen.queryByRole('dialog', { name: 'Internal title' })).toBeNull()
  })

  it('uses an explicit safe focus target instead of opening the first information tooltip', async () => {
    const closeRef = createRef<HTMLButtonElement>()
    render(
      <BottomSheet
        isOpen
        title="Cycle summary"
        onClose={vi.fn()}
        initialFocusRef={closeRef}
        footer={<Button ref={closeRef}>Close</Button>}
      >
        <InfoHint label="account balances" text="Balances at cycle close." />
      </BottomSheet>,
    )

    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Close' })))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('closes when the app route or selected cycle changes', () => {
    const onClose = vi.fn()
    render(
      <BottomSheet isOpen title="Repay loan" onClose={onClose}>
        <Button>Continue</Button>
      </BottomSheet>,
    )

    window.dispatchEvent(new Event(APP_CONTEXT_WILL_CHANGE_EVENT))

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('focuses the panel without opening the mobile keyboard when the first control is text entry', async () => {
    const previousWidth = window.innerWidth
    window.innerWidth = 500

    try {
      render(
        <BottomSheet isOpen title="Add record" onClose={vi.fn()}>
          <input aria-label="Record name" />
        </BottomSheet>,
      )

      const dialog = screen.getByRole('dialog', { name: 'Add record' })
      const focus = vi.spyOn(dialog, 'focus')

      await waitFor(() => expect(document.activeElement).toBe(dialog))
      expect(focus).toHaveBeenCalledWith({ preventScroll: true })
      expect(document.activeElement).not.toBe(screen.getByRole('textbox', { name: 'Record name' }))
    } finally {
      window.innerWidth = previousWidth
    }
  })

  it('does not push history state on open when user has not interacted with the page', () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userActivation')
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      value: { hasBeenActive: false },
    })
    const pushSpy = vi.spyOn(window.history, 'pushState')

    try {
      const { unmount } = render(
        <BottomSheet isOpen title="Unactivated sheet" onClose={vi.fn()}>
          <Button>Action</Button>
        </BottomSheet>,
      )
      expect(pushSpy).not.toHaveBeenCalled()
      unmount()
    } finally {
      pushSpy.mockRestore()
      if (originalDescriptor) {
        Object.defineProperty(navigator, 'userActivation', originalDescriptor)
      } else {
        delete (navigator as unknown as { userActivation?: unknown }).userActivation
      }
    }
  })

  it('restores the previous history state when an activated sheet closes', async () => {
    const originalDescriptor = Object.getOwnPropertyDescriptor(navigator, 'userActivation')
    Object.defineProperty(navigator, 'userActivation', {
      configurable: true,
      value: { hasBeenActive: true },
    })
    // Whatever an earlier test's sheet left behind is not this page's own state.
    window.history.replaceState(null, '')
    const pushSpy = vi.spyOn(window.history, 'pushState')
    const previousState = window.history.state

    try {
      const { unmount } = render(
        <BottomSheet isOpen title="Activated sheet" onClose={vi.fn()}>
          <Button>Action</Button>
        </BottomSheet>,
      )
      expect(pushSpy).toHaveBeenCalledTimes(1)
      expect(pushSpy).toHaveBeenCalledWith(
        expect.objectContaining({ modalId: expect.stringMatching(/^modal-/) }),
        '',
      )
      unmount()
      await waitFor(() => expect(window.history.state).toEqual(previousState))
    } finally {
      pushSpy.mockRestore()
      if (originalDescriptor) {
        Object.defineProperty(navigator, 'userActivation', originalDescriptor)
      } else {
        delete (navigator as unknown as { userActivation?: unknown }).userActivation
      }
    }
  })

  // The form is still on screen while the sheet slides away. The second tap of a double tap on Save
  // landed on it there, and saved the same thing again.
  it('lets nothing be pressed or sent on its way out', () => {
    const save = vi.fn((event: React.FormEvent) => event.preventDefault())
    const more = vi.fn()
    const sheet = (isOpen: boolean) => (
      <LazyMotion features={domMax}>
        <BottomSheet isOpen={isOpen} title="Add bill" onClose={vi.fn()} footer={<Button type="submit" form="bill">Save</Button>}>
          <form id="bill" onSubmit={save}><Button type="button" onClick={more}>More</Button></form>
        </BottomSheet>
      </LazyMotion>
    )
    const { rerender } = render(sheet(true))
    const [saveButton, moreButton] = [screen.getByRole('button', { name: 'Save' }), screen.getByRole('button', { name: 'More' })]
    fireEvent.click(moreButton)
    fireEvent.click(saveButton)
    expect([more.mock.calls.length, save.mock.calls.length]).toEqual([1, 1])

    rerender(sheet(false))
    expect(saveButton.isConnected).toBe(true)
    fireEvent.click(moreButton)
    fireEvent.click(saveButton)
    expect([more.mock.calls.length, save.mock.calls.length]).toEqual([1, 1])
  })
})
