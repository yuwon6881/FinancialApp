import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BucketImpactCard } from './BucketImpactCard'

const impact = { bucket: 'Essentials', before: 1625.52, after: 725.52 } as const
const warning = { bucket: 'Essentials', shortfall: 604.48, needs: { bills: 980, goals: 350, target: 0 } } as const

describe('BucketImpactCard', () => {
  it('says how short the amount leaves the bucket, what for, and that it can still be saved', () => {
    render(<BucketImpactCard impact={impact} warning={warning} currency="MYR" masked={false} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/604\.48 short for bills and commitments/)
    expect(alert.textContent).toMatch(/Bills still due.*980\.00/)
    expect(alert.textContent).toMatch(/Set aside for commitments.*350\.00/)
    expect(alert.textContent).toMatch(/You can still save it\./)
    expect(screen.getByRole('status').textContent).toMatch(/Essentials left this cycle/)
  })

  it('shows only the before and after when there is enough', () => {
    render(<BucketImpactCard impact={impact} warning={null} currency="MYR" masked={false} />)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps every amount, and the warning itself, hidden while sensitive figures are masked', () => {
    const { container } = render(<BucketImpactCard impact={{ ...impact, after: -10 }} warning={warning} currency="MYR" masked />)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(container.textContent).not.toMatch(/\d/)
    expect(container.querySelector('.text-red-600')).toBeNull()
  })
  it('leaves a transfer that waits for the tick to the tick, not to a line saying it can be saved', () => {
    render(<BucketImpactCard impact={impact} warning={warning} currency="MYR" masked={false}
      commitmentTransfer={{ required: true, confirmed: false, setConfirmed: () => {} }} />)
    const alert = screen.getByRole('alert')
    expect(screen.getByRole('checkbox', { name: 'Move it anyway' })).toBeTruthy()
    expect(alert.textContent).not.toMatch(/You can still save it/)
  })

  it('keeps long and many commitment names to one line each, and opens to every name in full', () => {
    const names = ['Holiday in Hokkaido with the whole family next December', 'SuperLongInsuranceRenewalNameWithoutAnySpacesAtAll', 'Car']
    render(<BucketImpactCard impact={impact} warning={{ ...warning, commitments: names }} currency="MYR" masked={false} />)
    const summary = screen.getByText('Set aside for 3 commitments')
    expect(summary.className).toContain('truncate')
    fireEvent.click(summary)
    for (const name of names) expect(screen.getByText(name).className).toContain('overflow-wrap:anywhere')
    expect(screen.getByText(/350\.00/).className).toContain('whitespace-nowrap')
  })

  it('cuts a single long name, never its amount', () => {
    render(<BucketImpactCard impact={impact} warning={{ ...warning, needs: { bills: 0, goals: 123456789.5, target: 0 }, commitments: ['A'.repeat(120)] }} currency="MYR" masked={false} />)
    expect(screen.getByText(`Set aside for ${'A'.repeat(120)}`).className).toContain('truncate')
    expect(screen.getByText(/123,456,789\.50/).className).toContain('shrink-0')
  })
})
