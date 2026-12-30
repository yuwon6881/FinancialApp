import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BucketImpactCard } from './BucketImpactCard'

const impact = { bucket: 'Essentials', before: 1625.52, after: 725.52 } as const
const warning = { bucket: 'Essentials', shortfall: 604.48, needs: { bills: 980, goals: 350, target: 0 } } as const

describe('BucketImpactCard', () => {
  it('says how short the amount leaves the bucket, what for, and that it can still be saved', () => {
    render(<BucketImpactCard impact={impact} warning={warning} currency="MYR" masked={false} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/604\.48 short for bills and commitments/)
    expect(alert.textContent).toMatch(/980\.00 in bills and .*350\.00 set aside for commitments\. You can still save it\./)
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
  it('tells a transfer that waits for the tick to tick it, not that it can be saved', () => {
    render(<BucketImpactCard impact={impact} warning={warning} currency="MYR" masked={false}
      commitmentTransfer={{ required: true, confirmed: false, setConfirmed: () => {} }} />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toMatch(/Tick Move it anyway to go ahead\./)
    expect(alert.textContent).not.toMatch(/You can still save it/)
  })
})
