import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { LazyMotion } from 'framer-motion'
import { SavingsGoalForm } from './SavingsGoalForm'

const loadFeatures = () => import('framer-motion').then(mod => mod.domAnimation)

beforeEach(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

function renderForm(overrides: Partial<Parameters<typeof SavingsGoalForm>[0]> = {}) {
  const props: Parameters<typeof SavingsGoalForm>[0] = {
    mode: 'add',
    currency: 'MYR',
    name: 'Car Insurance',
    target: '1200.00',
    date: '2027-06-01',
    fundingBucket: 'Rewards',
    priority: 'High',
    isRecurring: false,
    recurrenceMonths: '12',
    errors: {},
    releasedByLowerTarget: 0,
    requiredPerCycle: 100,
    formatSensitive: value => `RM ${value.toFixed(2)}`,
    onNameChange: vi.fn(),
    onTargetChange: vi.fn(),
    onDateChange: vi.fn(),
    onFundingBucketChange: vi.fn(),
    onPriorityChange: vi.fn(),
    onRecurringChange: vi.fn(),
    onRecurrenceMonthsChange: vi.fn(),
    onClearError: vi.fn(),
    onCancel: vi.fn(),
    onSubmit: vi.fn(event => event.preventDefault()),
    ...overrides,
  }
  return {
    props,
    ...render(
      <LazyMotion features={loadFeatures}>
        <SavingsGoalForm {...props} />
      </LazyMotion>,
    ),
  }
}

describe('SavingsGoalForm repeat toggle', () => {
  it('toggles recurring state via PillSwitch and hides cadence controls when off', () => {
    const { props } = renderForm({ isRecurring: false })

    const toggle = screen.getByRole('switch', { name: 'This repeats' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Repeat cadence presets' })).toBeNull()

    fireEvent.click(toggle)
    expect(props.onRecurringChange).toHaveBeenCalledWith(true)
  })

  it('shows cadence presets and custom months input when recurring is enabled', () => {
    const { props } = renderForm({ isRecurring: true, recurrenceMonths: '12' })

    expect(screen.getByText('Restarts every 12 months after completion.')).toBeDefined()
    const annualBtn = screen.getByRole('button', { name: 'Annual' })
    expect(annualBtn.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'Quarterly' }))
    expect(props.onRecurrenceMonthsChange).toHaveBeenCalledWith('3')
    expect(props.onClearError).toHaveBeenCalledWith('recurrence')

    const customInput = screen.getByLabelText('Repeat every (months)')
    fireEvent.change(customInput, { target: { value: '18' } })
    expect(props.onRecurrenceMonthsChange).toHaveBeenCalledWith('18')
  })
})
