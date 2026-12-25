import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginView } from './LoginView'
import * as api from '../lib/api'
import { getFingerprintAssertion, isPlatformAuthenticatorAvailable } from '../lib/webauthn'

vi.mock('../lib/api', () => ({
  fetchAuthStatus: vi.fn(),
  getFingerprintLoginOptions: vi.fn(),
  register: vi.fn(),
  login: vi.fn(),
  verifyTwoFactorLogin: vi.fn(),
  verifyFingerprintLogin: vi.fn(),
  getAvailableSecurityQuestions: vi.fn(),
  setupSecurityQuestions: vi.fn(),
  startSecurityQuestionsRecovery: vi.fn(),
  resetPasswordViaSecurityQuestions: vi.fn(),
  logout: vi.fn(),
}))

vi.mock('../lib/webauthn', () => ({
  isPlatformAuthenticatorAvailable: vi.fn().mockResolvedValue(false),
  getFingerprintAssertion: vi.fn(),
}))

describe('LoginView validation', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(false)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: false,
      registrationOpen: true,
      hasFingerprint: false,
      hasFingerprintOnDevice: false,
    })
  })

  it('hides device unlock when the account credential is registered on another device', async () => {
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(true)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: true,
      hasFingerprintOnDevice: false,
    })
    render(<LoginView onLoginSuccess={vi.fn()} />)

    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    await waitFor(() => expect(api.fetchAuthStatus).toHaveBeenCalledWith('alice'))
    expect(screen.queryByRole('button', { name: 'Unlock with device' })).toBeNull()
  })

  it('shows device unlock when this device credential belongs to the account', async () => {
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(true)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: true,
      hasFingerprintOnDevice: true,
    })
    render(<LoginView onLoginSuccess={vi.fn()} />)

    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByRole('button', { name: 'Unlock with device' })).toBeTruthy()
  })

  it('explains that this device is not recognized when the passkey is missing', async () => {
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(true)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: true,
      hasFingerprintOnDevice: true,
    })
    vi.mocked(api.getFingerprintLoginOptions).mockResolvedValue({
      challengeId: 'challenge-1',
      options: { challenge: 'AQID' },
    })
    vi.mocked(getFingerprintAssertion).mockRejectedValue(
      Object.assign(new Error('No matching passkey was found.'), { name: 'NotFoundError' }),
    )

    render(<LoginView onLoginSuccess={vi.fn()} />)
    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with device' }))

    expect(await screen.findByText('This device is not recognized')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Unlock with device' })).toBeNull()
    expect(screen.queryByText('No matching passkey was found.')).toBeNull()
  })

  it('shows this device is not recognized when the account passkey belongs to another device', async () => {
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(true)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: true,
      hasFingerprintOnDevice: false,
    })
    render(<LoginView onLoginSuccess={vi.fn()} />)

    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByText('This device is not recognized')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Unlock with device' })).toBeNull()
  })

  it('uses field errors, focuses the first invalid field, and makes no API mutation', async () => {
    render(<LoginView onLoginSuccess={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Create account' }))

    const username = screen.getByRole('textbox', { name: /Username/ })
    expect(screen.getByText('Username is required.')).not.toBeNull()
    expect(screen.getByText('Password is required.')).not.toBeNull()
    expect(screen.getByText('Confirm password is required.')).not.toBeNull()
    await waitFor(() => expect(document.activeElement).toBe(username))
    expect(api.register).not.toHaveBeenCalled()
    expect(api.login).not.toHaveBeenCalled()

    fireEvent.change(username, { target: { value: 'alex' } })
    expect(screen.queryByText('Username is required.')).toBeNull()
    expect(screen.getByText('Password is required.')).not.toBeNull()
  })

  it('cancels an in-flight device login when the login screen unmounts', async () => {
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(true)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: true,
      hasFingerprintOnDevice: true,
    })
    vi.mocked(api.getFingerprintLoginOptions).mockResolvedValue({
      challengeId: 'challenge-1',
      options: { challenge: 'AQID' },
    })
    let requestSignal: AbortSignal | undefined
    vi.mocked(getFingerprintAssertion).mockImplementation((_options, signal) => {
      requestSignal = signal
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' })), { once: true })
      })
    })

    const { unmount } = render(<LoginView onLoginSuccess={vi.fn()} />)
    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Unlock with device' }))

    await waitFor(() => expect(requestSignal).toBeDefined())
    unmount()

    expect(requestSignal?.aborted).toBe(true)
  })

  it('starts on the password step when a previous username is remembered and lets the user switch', async () => {
    localStorage.setItem('last_auth_username', 'alice')
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: false,
      hasFingerprintOnDevice: false,
    })

    render(<LoginView onLoginSuccess={vi.fn()} />)

    expect(await screen.findByText('alice')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByRole('textbox', { name: /Username/ })).toBeTruthy()
  })

  it('offers a Retry button when the initial auth status check fails without a cached value', async () => {
    vi.mocked(api.fetchAuthStatus)
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({
        isRegistered: true,
        registrationOpen: false,
        hasFingerprint: false,
        hasFingerprintOnDevice: false,
      })

    render(<LoginView onLoginSuccess={vi.fn()} />)

    const retry = await screen.findByRole('button', { name: 'Retry' })
    fireEvent.click(retry)

    expect(await screen.findByRole('button', { name: 'Continue' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()
  })

  it('carries the entered username into Forgot Password', async () => {
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: true,
      registrationOpen: false,
      hasFingerprint: false,
      hasFingerprintOnDevice: false,
    })

    render(<LoginView onLoginSuccess={vi.fn()} />)
    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Forgot Password?' }))

    expect((await screen.findByPlaceholderText('Enter your username') as HTMLInputElement).value).toBe('alice')
  })
})

describe('LoginView new-account recovery', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    vi.mocked(isPlatformAuthenticatorAvailable).mockResolvedValue(false)
    vi.mocked(api.fetchAuthStatus).mockResolvedValue({
      isRegistered: false,
      registrationOpen: true,
      hasFingerprint: false,
      hasFingerprintOnDevice: false,
    })
  })

  async function submitRegistration() {
    fireEvent.change(await screen.findByRole('textbox', { name: /Username/ }), { target: { value: 'alex' } })
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'Correct-Horse-9' } })
    fireEvent.change(screen.getByLabelText(/^Confirm password/), { target: { value: 'Correct-Horse-9' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  }

  it('moves to sign-in when the account is created but the automatic sign-in fails', async () => {
    // With Auth:MaxUsers = 1 the form stayed in register mode, so a retry hit "Registration is closed"
    // for the account that had just been created.
    vi.mocked(api.register).mockResolvedValue(undefined)
    vi.mocked(api.login).mockRejectedValueOnce(new Error('Network unavailable'))
    const onLoginSuccess = vi.fn()
    render(<LoginView onLoginSuccess={onLoginSuccess} />)

    await submitRegistration()

    expect(await screen.findByText(/account was created/i)).toBeTruthy()
    expect(screen.queryByLabelText(/^Confirm password/)).toBeNull()

    vi.mocked(api.login).mockResolvedValueOnce({ token: 't', username: 'alex', hasSetupSecurityQuestions: true })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    await waitFor(() => expect(onLoginSuccess).toHaveBeenCalledWith('t', 'alex'))
    expect(api.register).toHaveBeenCalledTimes(1)
  })

  it('offers Sign out on the security-question screen and ends that session', async () => {
    vi.mocked(api.register).mockResolvedValue(undefined)
    vi.mocked(api.login).mockResolvedValue({ token: 't', username: 'alex', hasSetupSecurityQuestions: false })
    vi.mocked(api.getAvailableSecurityQuestions).mockResolvedValue(['First pet?', 'First school?', 'Home town?'])
    vi.mocked(api.logout).mockResolvedValue(undefined)
    const onLoginSuccess = vi.fn()
    render(<LoginView onLoginSuccess={onLoginSuccess} />)

    await submitRegistration()
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(api.logout).toHaveBeenCalled())
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy()
    expect(onLoginSuccess).not.toHaveBeenCalled()
  })
})
