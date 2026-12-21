import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { stabilityRecoveryFixture } from '../../test/fixtures/stabilityRecovery'
import { StabilityRecoveryExceptionCard } from './StabilityRecoveryExceptionCard'

const format = (value: number) => `$${value.toFixed(2)}`

const due = stabilityRecoveryFixture({
  isActive: true,
  outstandingShortfall: 900,
  paymentThisCycle: 300,
  putBackThisCycle: 120,
  dueThisCycle: 180,
  status: 'due',
  currentBalance: 9100,
})

describe('StabilityRecoveryExceptionCard', () => {
  it('names what is still due this cycle and what is owed overall, and opens the plan', () => {
    const onOpen = vi.fn()
    render(<StabilityRecoveryExceptionCard recovery={due} formatSensitive={format} onOpenEmergencyFund={onOpen} />)

    expect(screen.getByText('Emergency fund payment due')).toBeTruthy()
    expect(screen.getByText(/Put back \$180\.00 this cycle · \$900\.00 still owed\./)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /View plan/ }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it.each([
    ['deferred', { status: 'deferred' as const, dueThisCycle: 0, paymentThisCycle: 0, isDeferred: true }],
    ['covered', { status: 'covered' as const, dueThisCycle: 0, putBackThisCycle: 300 }],
    ['clear', { status: 'clear' as const, outstandingShortfall: 0, dueThisCycle: 0, isActive: false }],
  ])('stays off Today while the cycle is %s', (_name, overrides) => {
    const { container } = render(
      <StabilityRecoveryExceptionCard recovery={{ ...due, ...overrides }} formatSensitive={format} />,
    )
    expect(container.firstChild).toBeNull()
  })
})
