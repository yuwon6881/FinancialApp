// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { InfoHint } from './InfoHint'

describe('InfoHint', () => {
  afterEach(cleanup)

  it('opens on tap and names what it explains', () => {
    render(<InfoHint label="portfolio value" text="Investments plus cash." />)
    const button = screen.getByRole('button', { name: 'What is portfolio value?' })
    fireEvent.click(button)
    expect(screen.getByRole('tooltip').textContent).toContain('Investments plus cash.')
    expect(button.getAttribute('aria-expanded')).toBe('true')
  })

  it('takes only its glyph’s room beside the label, at both target sizes', () => {
    render(<InfoHint label="cash" text="Uninvested." />)
    const classes = screen.getByRole('button').className.split(' ')
    // 44 - 2 x 13 and 28 - 2 x 5: 18px in the line, however big the target is.
    expect(classes).toEqual(expect.arrayContaining(['size-11', '-m-[13px]', 'lg:size-7', 'lg:-m-[5px]']))
  })
})
