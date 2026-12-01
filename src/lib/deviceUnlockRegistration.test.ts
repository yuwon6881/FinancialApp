import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Capacitor } from '@capacitor/core'
import { SecureStorage } from '@aparajita/capacitor-secure-storage'
import {
  DEVICE_UNLOCK_REGISTRATION_EVENT,
  forgetDeviceUnlockCredential,
  getDeviceUnlockRegistrationMarker,
  getRegisteredDeviceCredentialId,
  rememberDeviceUnlockCredential,
  rememberLocalDeviceUnlockCredential,
  syncDeviceUnlockFromSecureStorage,
} from './deviceUnlockRegistration'

describe('device unlock registration', () => {
  beforeEach(() => localStorage.clear())

  it('keeps enrolled credentials scoped to the account on this browser', () => {
    rememberDeviceUnlockCredential(' Alice ', 'AQID')

    expect(getRegisteredDeviceCredentialId('alice')).toBe('010203')
    expect(getRegisteredDeviceCredentialId('bob')).toBeNull()
    expect(getDeviceUnlockRegistrationMarker('bob')).toBeNull()

    // Once Bob has an account-specific registration, it cannot replace Alice's mapping.
    rememberDeviceUnlockCredential('bob', 'BAUG')
    expect(getRegisteredDeviceCredentialId('alice')).toBe('010203')
    expect(getRegisteredDeviceCredentialId('bob')).toBe('040506')
  })

  it('clears only the local mapping for the removed credential', () => {
    rememberDeviceUnlockCredential('alice', 'AQID')
    forgetDeviceUnlockCredential('alice', '010203')

    expect(getRegisteredDeviceCredentialId('alice')).toBeNull()
  })

  it('does not treat an old imprecise enrollment marker as proof on this device', () => {
    localStorage.setItem('fingerprint_credential_id_on_this_device:ALICE', 'already_enrolled')
    localStorage.setItem('fingerprint_credential_id_on_this_device', 'already_enrolled')

    expect(getDeviceUnlockRegistrationMarker('alice')).toBeNull()
    expect(getDeviceUnlockRegistrationMarker('bob')).toBeNull()
  })

  it('does not restore a removed native enrollment from Secure Storage', async () => {
    // Use the plugin's web backing store while enabling the native registration path.
    const platform = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
    const credentialKey = 'fingerprint_credential_id_on_this_device:ALICE'
    try {
      await SecureStorage.set(credentialKey, '010203')
      await SecureStorage.set('last_enrolled_username', 'alice')
      await syncDeviceUnlockFromSecureStorage()
      expect(getRegisteredDeviceCredentialId('alice')).toBe('010203')

      await forgetDeviceUnlockCredential('alice', '010203')
      await syncDeviceUnlockFromSecureStorage()

      expect(await SecureStorage.get(credentialKey)).toBeNull()
      expect(await SecureStorage.get('last_enrolled_username')).toBeNull()
      expect(getRegisteredDeviceCredentialId('alice')).toBeNull()
    } finally {
      platform.mockRestore()
    }
  })

  it('announces every marker change so a live session can re-ask for its device status', () => {
    const listener = vi.fn()
    window.addEventListener(DEVICE_UNLOCK_REGISTRATION_EVENT, listener)
    try {
      rememberDeviceUnlockCredential('alice', 'AQID')
      expect(listener).toHaveBeenCalledTimes(1)

      forgetDeviceUnlockCredential('alice', '010203')
      expect(listener).toHaveBeenCalledTimes(2)

      // Removing a credential this browser never enrolled changes nothing to announce.
      forgetDeviceUnlockCredential('alice', '040506')
      expect(listener).toHaveBeenCalledTimes(2)

    } finally {
      window.removeEventListener(DEVICE_UNLOCK_REGISTRATION_EVENT, listener)
    }
  })
})

describe('rememberLocalDeviceUnlockCredential', () => {
  beforeEach(() => localStorage.clear())

  it('records a platform credential and refuses one reached from another device', () => {
    expect(rememberLocalDeviceUnlockCredential('sam', { id: 'AQID', authenticatorAttachment: 'cross-platform' }, false)).toBe(false)
    expect(getRegisteredDeviceCredentialId('sam')).toBeNull()

    expect(rememberLocalDeviceUnlockCredential('sam', { id: 'AQID', authenticatorAttachment: 'platform' }, false)).toBe(true)
    expect(getRegisteredDeviceCredentialId('sam')).toBe('010203')
  })

  it('refuses an unknown attachment on the web but accepts it from the native app', () => {
    expect(rememberLocalDeviceUnlockCredential('sam', { id: 'AQID', authenticatorAttachment: null }, false)).toBe(false)
    expect(rememberLocalDeviceUnlockCredential('sam', { id: 'AQID' }, true)).toBe(true)
  })
})
