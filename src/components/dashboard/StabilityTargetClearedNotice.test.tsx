import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StabilityRecovery } from '../../types'
import { stabilityRecoveryFixture } from '../../test/fixtures/stabilityRecovery'
import { StabilityTargetClearedNotice } from './StabilityTargetClearedNotice'

const recovery = (overrides: Partial<StabilityRecovery> = {}): StabilityRecovery =>
  stabilityRecoveryFixture({ clearedAtTargetThisCycle: 2625, ...overrides })

const format = (value: number) => `$${value.toFixed(2)}`

afterEach(() => localStorage.clear())

describe('StabilityTargetClearedNotice', () => {
  it('says the plan ended because the fund reached its target, and links to the target', () => {
    const onChangeTarget = vi.fn()
    render(<StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" formatSensitive={format} onChangeTarget={onChangeTarget} />)

    expect(screen.getByRole('region', { name: 'Stability fund back at target' })).toBeTruthy()
    expect(screen.getByText(/reached its \$10000\.00 target this cycle/)).toBeTruthy()
    expect(screen.getByText(/\$2625\.00 left on your put-back plan no longer needs to go back/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Raise target' }))
    expect(onChangeTarget).toHaveBeenCalledOnce()
  })

  it('stays hidden while money is still owed or nothing was dropped', () => {
    const { container, rerender } = render(
      <StabilityTargetClearedNotice recovery={recovery({ isActive: true, outstandingShortfall: 300 })} cycleKey="2026-07" formatSensitive={format} />,
    )
    expect(container.firstChild).toBeNull()

    rerender(<StabilityTargetClearedNotice recovery={recovery({ clearedAtTargetThisCycle: 0 })} cycleKey="2026-07" formatSensitive={format} />)
    expect(container.firstChild).toBeNull()

    rerender(<StabilityTargetClearedNotice recovery={undefined} cycleKey="2026-07" formatSensitive={format} />)
    expect(container.firstChild).toBeNull()
  })

  it('stays hidden once the fund is below its current target, or has none', () => {
    const { container, rerender } = render(
      <StabilityTargetClearedNotice recovery={recovery({ target: 12000 })} cycleKey="2026-07" formatSensitive={format} />,
    )
    expect(container.firstChild).toBeNull()
    rerender(<StabilityTargetClearedNotice recovery={recovery({ target: 0 })} cycleKey="2026-07" formatSensitive={format} />)
    expect(container.firstChild).toBeNull()
  })

  it('does not carry one account\'s dismissal over to another', () => {
    const { container, rerender } = render(
      <StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" account="ana" formatSensitive={format} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(container.firstChild).toBeNull()
    rerender(<StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" account="ben" formatSensitive={format} />)
    expect(screen.getByRole('region', { name: 'Stability fund back at target' })).toBeTruthy()
  })

  it('stays dismissed for that cycle only', () => {
    const { container, unmount } = render(
      <StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" formatSensitive={format} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(container.firstChild).toBeNull()
    unmount()

    const again = render(<StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" formatSensitive={format} />)
    expect(again.container.firstChild).toBeNull()
    again.unmount()

    render(<StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-08" formatSensitive={format} />)
    expect(screen.getByRole('region', { name: 'Stability fund back at target' })).toBeTruthy()
  })

  it('scopes dismissal per account owner', () => {
    const alice = render(
      <StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" account="alice" formatSensitive={format} />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(alice.container.firstChild).toBeNull()
    alice.unmount()

    render(<StabilityTargetClearedNotice recovery={recovery()} cycleKey="2026-07" account="bob" formatSensitive={format} />)
    expect(screen.getByRole('region', { name: 'Stability fund back at target' })).toBeTruthy()
  })
})
