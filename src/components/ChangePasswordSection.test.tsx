import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ChangePasswordSection } from './ChangePasswordSection'

const { changePassword, showToast } = vi.hoisted(() => ({
  changePassword: vi.fn(),
  showToast: vi.fn(),
}))

vi.mock('../lib/api', () => ({ changePassword }))
vi.mock('../contexts/AppContext', () => ({
  useAppUi: () => ({ showToast }),
}))

describe('ChangePasswordSection', () => {
  it('rejects reusing the current password without calling the API', () => {
    render(<ChangePasswordSection hideSensitive={false} onToast={showToast} />)
    fireEvent.click(screen.getByRole('button', { name: 'Change Password' }))

    fireEvent.change(screen.getByLabelText(/^Current password/), { target: { value: 'SameSecret12!' } })
    fireEvent.change(screen.getByLabelText(/^New password/), { target: { value: 'SameSecret12!' } })
    fireEvent.change(screen.getByLabelText(/^Confirm new password/), { target: { value: 'SameSecret12!' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(screen.getByRole('alert').textContent).toContain('New password must be different from your current password.')
    expect(changePassword).not.toHaveBeenCalled()
  })
})
