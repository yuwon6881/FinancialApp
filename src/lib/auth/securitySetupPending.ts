// Sign-in establishes the session (cookie plus the local session flag) before an account without
// security questions is shown their setup. This marker records that the setup is still owed, so a
// reload in between cannot open the app as if it were done: startup ends that session instead, and
// the next sign-in asks for the questions again because the server still reports them missing.
const SECURITY_SETUP_PENDING_KEY = 'auth_security_setup_pending'

export function markSecuritySetupPending(): void {
  try {
    localStorage.setItem(SECURITY_SETUP_PENDING_KEY, '1')
  } catch (error) {
    console.warn('Could not record the pending security-question setup.', error)
  }
}

export function clearSecuritySetupPending(): void {
  try {
    localStorage.removeItem(SECURITY_SETUP_PENDING_KEY)
  } catch (error) {
    console.warn('Could not clear the pending security-question setup.', error)
  }
}

export function isSecuritySetupPending(): boolean {
  try {
    return localStorage.getItem(SECURITY_SETUP_PENDING_KEY) === '1'
  } catch {
    return false
  }
}
