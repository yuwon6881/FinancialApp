import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { StabilityReloadIntent } from '../../../types'
import { StabilityReloadIntentCard, type StabilityReloadIntentCardProps } from './StabilityReloadIntentCard'

const onCycles = vi.fn()
function Card(props: Partial<StabilityReloadIntentCardProps>) {
  const [intent, setIntent] = useState<StabilityReloadIntent>(props.intent ?? 'Unanswered')
  const [cycles, setCycles] = useState<number | null>(props.repaymentCycles ?? null)
  return (
    <StabilityReloadIntentCard
      date="2026-08-20" amount="240.00" cycleDay={1} currency="MYR" hideSensitive={false}
      {...props}
      intent={intent}
      repaymentCycles={cycles}
      onIntentChange={setIntent}
      onRepaymentCyclesChange={value => { onCycles(value); setCycles(value) }}
    />
  )
}
const summary = () => screen.getByTestId('stability-repayment-summary').textContent

describe('StabilityReloadIntentCard', () => {
  it('starts unanswered and asks how long only once the money is coming back', () => {
    render(<Card />)
    expect(screen.queryByRole('radio', { checked: true })).toBeNull()
    expect(screen.queryByTestId('stability-repayment-summary')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: "This one's spent for good" }))
    expect(screen.queryByTestId('stability-repayment-summary')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: "I'll put this back" }))
    expect(summary()).toMatch(/80\.00 per cycle/)
    expect(summary()).toMatch(/3 payments/)
    expect(summary()).toMatch(/First Sep 2026.*Last Nov 2026/)
  })

  it('takes a usual length in one tap and any other through the stepper', () => {
    render(<Card intent="Required" />)
    fireEvent.click(screen.getByRole('radio', { name: '1 cycle' }))
    expect(summary()).toMatch(/240\.00 in one payment/)
    expect(summary()).toMatch(/Sep 2026 cycle/)
    expect(screen.getByRole('button', { name: 'One cycle fewer' })).toHaveProperty('disabled', true)

    fireEvent.click(screen.getByRole('button', { name: 'One cycle more' }))
    expect(onCycles).toHaveBeenLastCalledWith(2)
    expect(summary()).toMatch(/120\.00 per cycle/)

    fireEvent.click(screen.getByRole('radio', { name: '24 cycles' }))
    expect(screen.getByRole('button', { name: 'One cycle more' })).toHaveProperty('disabled', true)
  })

  it('moves the answer with the arrow keys', () => {
    render(<Card />)
    fireEvent.keyDown(screen.getByRole('radio', { name: "I'll put this back" }), { key: 'ArrowRight' })
    expect(screen.getByRole('radio', { name: "This one's spent for good" }).getAttribute('aria-checked')).toBe('true')
  })

  it('never shows a payment amount while sensitive figures are hidden', () => {
    render(<Card intent="Required" hideSensitive />)
    expect(summary()).not.toMatch(/80\.00|MYR|RM/)
    expect(summary()).toMatch(/3 payments/)
  })
})
