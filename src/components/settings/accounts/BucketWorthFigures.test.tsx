import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BucketWorthFigures } from './BucketWorthFigures'

describe('Growth bucket worth today', () => {
  it('shows the portfolio value, not the ledger balance plus the gain, when money is still waiting to be sent', () => {
    // 5,521.24 set aside in the ledger; only 4,459.43 reached the broker, now worth 4,327.24.
    render(<BucketWorthFigures
      moneyIn={5521.24}
      value={{ kind: 'known', worth: 4327.24, sent: 4459.43, gain: -132.19 }}
      currency="MYR"
      hideSensitive={false}
    />)

    const worth = screen.getByText('Worth today').nextElementSibling as HTMLElement
    expect(worth.textContent).toMatch(/RM\s?4,327\.24/)
    expect(worth.textContent).not.toMatch(/5,389\.05/)
    expect(screen.getByText(/RM\s?132\.19 below net broker deposits/)).toBeTruthy()
    expect(screen.getByText(/RM\s?5,521\.24/)).toBeTruthy()
  })

  it('keeps worth today unknown when a price or rate is missing', () => {
    render(<BucketWorthFigures moneyIn={5521.24} value={{ kind: 'unknown' }} currency="MYR" hideSensitive={false} />)

    expect(screen.getByText('Unknown')).toBeTruthy()
  })
})
