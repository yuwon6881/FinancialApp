import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DatePicker } from './DatePicker'

describe('DatePicker shortcuts', () => {
  afterEach(() => { vi.useRealTimers() })

  it('takes Today and Yesterday from the calendar in Malaysia, not the clock of the device', () => {
    // Past midnight in Kuala Lumpur, still New Year's Eve on a device set to UTC.
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-31T17:00:00Z'))
    const onChange = vi.fn()
    render(<DatePicker value="" onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: /choose date/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Today' }))
    expect(onChange).toHaveBeenLastCalledWith('2027-01-01')

    fireEvent.click(screen.getByRole('button', { name: /choose date/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }))
    expect(onChange).toHaveBeenLastCalledWith('2026-12-31')
  })
})
