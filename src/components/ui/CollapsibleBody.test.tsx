import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { CollapsibleBody } from './CollapsibleBody'

const body = (open: boolean, lazy = true) => <CollapsibleBody id="details" open={open} lazy={lazy}><button type="button">Edit</button></CollapsibleBody>
const box = () => document.getElementById('details')!

describe('CollapsibleBody', () => {
  it('draws a lazy body only once it is opened', () => {
    render(body(false))

    expect(screen.queryByText('Edit')).toBeNull()
    // The element a row's aria-controls names is there either way.
    expect(box()).toBeTruthy()
  })

  it('keeps what was typed in a closed body unless it is lazy', () => {
    const view = render(body(true, false))

    view.rerender(body(false, false))
    fireEvent.transitionEnd(box())
    expect(screen.getByText('Edit')).toBeTruthy()
    expect(box().hasAttribute('inert')).toBe(true)
  })

  it('takes its controls out of reach the moment it starts closing, and clears them once closed', () => {
    const view = render(body(true))
    expect(box().hasAttribute('inert')).toBe(false)

    view.rerender(body(false))
    expect(box().hasAttribute('inert')).toBe(true)
    expect(screen.getByText('Edit')).toBeTruthy()

    fireEvent.transitionEnd(box())
    expect(screen.queryByText('Edit')).toBeNull()
  })

  it('keeps its content when a control inside it finishes a transition, or when it is reopened', () => {
    const view = render(body(true))
    fireEvent.transitionEnd(box())
    view.rerender(body(false))
    fireEvent.transitionEnd(screen.getByText('Edit'))
    expect(screen.getByText('Edit')).toBeTruthy()

    view.rerender(body(true))
    fireEvent.transitionEnd(box())
    expect(screen.getByText('Edit')).toBeTruthy()
    expect(box().hasAttribute('inert')).toBe(false)
  })
})
