import { Capacitor } from '@capacitor/core'
import { base64UrlToHex } from './webauthn'

const DEVICE_CREDENTIAL_ID_KEY_PREFIX = 'fingerprint_credential_id_on_this_device:'
const LAST_ENROLLED_USERNAME_KEY = 'fingerprint_last_enrolled_username'

export function getLastEnrolledUsername(): string | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage.getItem(LAST_ENROLLED_USERNAME_KEY) || null
}

function rememberEnrolledUsername(username: string): void {
  if (typeof localStorage === 'undefined' || !username.trim()) return
  localStorage.setItem(LAST_ENROLLED_USERNAME_KEY, username.trim())
}

let nativeStorageWrite: Promise<void> = Promise.resolve()
let registrationRevision = 0

function changeNativeStorage(username: string, credential: string, remove = false): Promise<void> {
  if (!Capacitor.isNativePlatform()) return Promise.resolve()
  registrationRevision += 1
  nativeStorageWrite = nativeStorageWrite.then(async () => {
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage')
    const key = storageKey(username)
    if (remove) {
      if (normalizeCredentialId(await SecureStorage.get(key) as string | null) !== credential) return
      await SecureStorage.remove(key)
      const lastUser = await SecureStorage.get('last_enrolled_username')
      if (typeof lastUser === 'string' && storageKey(lastUser) === key) {
        await SecureStorage.remove('last_enrolled_username')
      }
      return
    }
    await SecureStorage.set(key, credential)
    await SecureStorage.set('last_enrolled_username', username.trim())
  }).catch(err => { console.warn('Could not update device unlock in SecureStorage', err) })
  return nativeStorageWrite
}

export async function syncDeviceUnlockFromSecureStorage(): Promise<void> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return
  try {
    const { SecureStorage } = await import('@aparajita/capacitor-secure-storage')
    const revision = registrationRevision
    await nativeStorageWrite
    const lastUser = (await SecureStorage.get('last_enrolled_username')) as string | null
    if (lastUser && !localStorage.getItem(LAST_ENROLLED_USERNAME_KEY)) {
      const cred = (await SecureStorage.get(storageKey(lastUser))) as string | null
      if (revision === registrationRevision && cred && !localStorage.getItem(storageKey(lastUser))) {
        rememberEnrolledUsername(lastUser)
        localStorage.setItem(storageKey(lastUser), cred)
        announceRegistrationChange()
      }
    }
  } catch (err) {
    console.warn('Could not sync device unlock from SecureStorage', err)
  }
}

function storageKey(username: string): string {
  return `${DEVICE_CREDENTIAL_ID_KEY_PREFIX}${username.trim().toUpperCase()}`
}

/**
 * Fired whenever this browser's enrollment marker changes. `fetchAuthStatus` answers
 * `hasFingerprintOnDevice` from that marker, so a live session's cached answer goes
 * stale the moment Settings enrolls or removes a credential — the sensitive-reveal
 * prompt would keep demanding a password until the next cold launch. Every writer
 * below announces the change so listeners can re-ask instead of waiting for a reload.
 */
export const DEVICE_UNLOCK_REGISTRATION_EVENT = 'device-unlock-registration-changed'

function announceRegistrationChange(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(DEVICE_UNLOCK_REGISTRATION_EVENT))
}

function normalizeCredentialId(value: string | null): string | null {
  if (!value || value === 'already_enrolled') return null
  if (/^(?:[0-9a-f]{2})+$/i.test(value)) return value.toUpperCase()
  try {
    return base64UrlToHex(value)
  } catch {
    return null
  }
}

export function getDeviceUnlockRegistrationMarker(username: string): string | null {
  return getRegisteredDeviceCredentialId(username)
}

/** Returns the credential this browser recorded for this account at enrollment time. */
export function getRegisteredDeviceCredentialId(username: string): string | null {
  if (!username.trim()) return null
  return normalizeCredentialId(localStorage.getItem(storageKey(username)))
}

export function rememberDeviceUnlockCredential(username: string, credentialId: string): void {
  if (!username.trim()) return
  let normalized: string
  try {
    normalized = base64UrlToHex(credentialId)
  } catch {
    return
  }
  if (!normalized) return
  localStorage.setItem(storageKey(username), normalized)
  rememberEnrolledUsername(username)
  void changeNativeStorage(username, normalized)
  announceRegistrationChange()
}

export async function forgetDeviceUnlockCredential(username: string, credentialId: string): Promise<void> {
  const normalized = normalizeCredentialId(credentialId)
  if (!normalized || !username.trim()) return

  const accountKey = storageKey(username)
  const accountValue = localStorage.getItem(accountKey)
  let changed = false
  // Only clear a marker when it names the credential being removed.
  if (normalizeCredentialId(accountValue) === normalized) {
    localStorage.removeItem(accountKey)
    const lastUser = getLastEnrolledUsername()
    if (lastUser && storageKey(lastUser) === accountKey) localStorage.removeItem(LAST_ENROLLED_USERNAME_KEY)
    changed = true
  }
  const nativeRemoval = changeNativeStorage(username, normalized, true)
  if (changed) announceRegistrationChange()
  await nativeRemoval
}

/**
 * Records the marker only for a credential this device holds itself. A passkey reached over hybrid
 * transport answers from another phone, and arming the installed-PWA launch gate against it would
 * demand a credential this device cannot produce (SEC-17). The native app asks only for
 * immediately available credentials, so a missing attachment there still means "on this device".
 */
export function rememberLocalDeviceUnlockCredential(
  username: string,
  credential: { id: string; authenticatorAttachment?: string | null },
  isNative: boolean,
): boolean {
  const attachment = credential.authenticatorAttachment ?? null
  if (attachment !== 'platform' && !(isNative && attachment === null)) return false
  rememberDeviceUnlockCredential(username, credential.id)
  return true
}
