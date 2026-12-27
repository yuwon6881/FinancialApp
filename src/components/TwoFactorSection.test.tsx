import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import { TwoFactorSection } from './TwoFactorSection'

vi.mock('../lib/api', () => ({
  getTwoFactorStatus: vi.fn(),
  setupTotp: vi.fn(),
  enableTotp: vi.fn(),
}))
vi.mock('qrcode', () => ({ default: { toDataURL: vi.fn(async () => 'data:image/png;base64,AA') } }))

const open = () => fireEvent.click(screen.getByRole('button', { name: /Two-Factor Authentication/ }))

describe('TwoFactorSection', () => {
  beforeEach(() => { vi.clearAllMocks() })

  it('offers only a retry while it cannot tell whether two-factor is on', async () => {
    vi.mocked(api.getTwoFactorStatus).mockRejectedValue(new Error('offline'))
    render(<TwoFactorSection hideSensitive={false} />)
    open()
    await screen.findByRole('button', { name: 'Retry' })
    expect(screen.queryByRole('button', { name: 'Enable two-factor authentication' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Change recovery questions' })).toBeNull()
  })

  it('says other devices are logged out, before and after turning it on', async () => {
    vi.mocked(api.getTwoFactorStatus).mockResolvedValue({ enabled: false } as never)
    vi.mocked(api.setupTotp).mockResolvedValue({ secret: 'SECRET', otpauthUri: 'otpauth://x' } as never)
    vi.mocked(api.enableTotp).mockResolvedValue({ recoveryCodes: ['one'] } as never)
    const onToast = vi.fn()
    const onSessionsRevoked = vi.fn()
    render(<TwoFactorSection hideSensitive={false} onToast={onToast} onSessionsRevoked={onSessionsRevoked} />)
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Enable two-factor authentication' }))
    expect(screen.getByText(/logs out your other devices/)).toBeTruthy()
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: 'pw' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    fireEvent.change(await screen.findByLabelText(/Authenticator verification code/), { target: { value: '123456' } })
    expect(onSessionsRevoked).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(onSessionsRevoked).toHaveBeenCalledTimes(1))
    expect(onToast).toHaveBeenCalledWith(expect.stringContaining('Other devices were logged out'), expect.any(String), 'success')
  })
})
