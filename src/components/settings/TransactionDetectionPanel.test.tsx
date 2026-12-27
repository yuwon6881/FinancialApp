import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { usePurchaseCapture } from '../../app/usePurchaseCapture'
import { TransactionDetectionPanel } from './TransactionDetectionPanel'

const detection = (over: Record<string, unknown> = {}) => ({
  supported: true, applications: [], applicationsLoading: false, error: null, busy: false,
  state: { candidates: [], packages: ['bank'], enabled: true, access: true, notifications: true },
  accessSettings: vi.fn(), refresh: vi.fn(), ...over,
}) as unknown as ReturnType<typeof usePurchaseCapture>

const openSetup = (value: ReturnType<typeof usePurchaseCapture>) => {
  render(<TransactionDetectionPanel detection={value} tab="settings" hidden={false} formOpen={false} />)
  fireEvent.click(screen.getByRole('button', { name: /Manage detection|Finish setup/ }))
}

describe('TransactionDetectionPanel', () => {
  it('opens Android settings to review access that outlived detection, rather than asking to turn it on', () => {
    const value = detection({ state: { candidates: [], packages: ['bank'], enabled: false, access: true, notifications: true } })
    openSetup(value)
    fireEvent.click(screen.getByRole('button', { name: 'Review access' }))
    expect(value.accessSettings).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Agree and continue' })).toBeNull()
  })

  it('shows what went wrong inside the setup sheet', () => {
    openSetup(detection({ error: 'Installed apps could not be listed. Try again.' }))
    expect(screen.getAllByRole('alert', { hidden: true })).toHaveLength(2)
  })
})
