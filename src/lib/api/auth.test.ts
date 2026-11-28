import { beforeEach, describe, expect, it, vi } from 'vitest'

const client = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  invalidateCache: vi.fn(),
  jsonBody: (body: unknown) => ({ body: JSON.stringify(body) }),
  noteSessionUnlocked: vi.fn(),
  request: vi.fn(),
  requestVoid: vi.fn(),
}))
vi.mock('./client', () => client)

import { login, logout, setupSecurityQuestions, verifyTwoFactorLogin } from './auth'
import { isSecuritySetupPending } from '../auth/securitySetupPending'

describe('security-question setup marker', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    client.apiFetch.mockResolvedValue(new Response(null, { status: 204 }))
    client.requestVoid.mockResolvedValue(undefined)
  })

  it('records the owed setup before the session is stored, and clears it once the questions are saved', async () => {
    client.request.mockResolvedValue({ token: 't', username: 'bob', hasSetupSecurityQuestions: false })

    await login({ username: 'bob', password: 'pw' })
    expect(isSecuritySetupPending()).toBe(true)
    expect(localStorage.getItem('auth_session')).toBe('1')

    await setupSecurityQuestions([{ questionId: 0, answer: 'a' }])
    expect(isSecuritySetupPending()).toBe(false)
  })

  it('marks a two-factor sign-in that still owes setup, and sign-out clears it', async () => {
    client.request.mockResolvedValue({ token: 't', username: 'bob', hasSetupSecurityQuestions: false })
    await verifyTwoFactorLogin('pending', '123456')
    expect(isSecuritySetupPending()).toBe(true)

    await logout()
    expect(isSecuritySetupPending()).toBe(false)
    expect(localStorage.getItem('auth_session')).toBeNull()
  })

  it('does not mark an account whose questions are already set', async () => {
    localStorage.setItem('auth_security_setup_pending', '1')
    client.request.mockResolvedValue({ token: 't', username: 'alice', hasSetupSecurityQuestions: true })

    await login({ username: 'alice', password: 'pw' })
    expect(isSecuritySetupPending()).toBe(false)
  })
})
