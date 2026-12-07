import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'

const api = vi.hoisted(() => ({
  changePassword: vi.fn(),
  getTwoFactorStatus: vi.fn(),
  setupTotp: vi.fn(),
  enableTotp: vi.fn(),
  disableTotp: vi.fn(),
  regenerateRecoveryCodes: vi.fn(),
}))
vi.mock('../lib/api', () => api)

import { AppUiContext } from '../contexts/AppContext'
import { ChangePasswordSection } from './ChangePasswordSection'
import { TwoFactorSection } from './TwoFactorSection'

// Settings mounts these sections without an onToast prop, so every confirmation and failure used to
// be dropped. They now report through the app's toast surface when no callback is given.
function withToasts(showToast: ReturnType<typeof vi.fn>, children: ReactNode) {
  return <AppUiContext.Provider value={{ showToast } as never}>{children}</AppUiContext.Provider>
}

describe('Security settings toasts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.getTwoFactorStatus.mockResolvedValue({ enabled: false })
  })

  it('reports a password change result through the app toast', async () => {
    const showToast = vi.fn()
    api.changePassword.mockRejectedValueOnce(new Error('Current password is incorrect.'))
    render(withToasts(showToast, <ChangePasswordSection hideSensitive={false} />))

    fireEvent.change(screen.getByLabelText(/^Current password/), { target: { value: 'old-Password-1' } })
    fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: 'New-Password-22' } })
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), { target: { value: 'New-Password-22' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Current password is incorrect.', 'Error', 'error'))
  })

  it('reports a failed two-factor setup start through the app toast', async () => {
    const showToast = vi.fn()
    api.setupTotp.mockRejectedValueOnce(new Error('Two-factor setup is unavailable.'))
    render(withToasts(showToast, <TwoFactorSection hideSensitive={false} />))

    fireEvent.click(screen.getByRole('button', { name: /Two-Factor Authentication/i }))
    fireEvent.click(await screen.findByRole('button', { name: /Set up two-factor|Enable two-factor/i }))
    expect(api.setupTotp).not.toHaveBeenCalled()
    fireEvent.change(await screen.findByPlaceholderText('Password'), { target: { value: 'account-password' } })
    fireEvent.click(screen.getByRole('button', { name: /^Confirm$/ }))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Two-factor setup is unavailable.', 'Error', 'error'))
  })
})
