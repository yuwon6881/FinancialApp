import { Input } from './ui/Input'
import React, { useEffect, useState } from 'react'
import { ShieldCheck, ShieldOff, KeyRound } from 'lucide-react'
import * as api from '../lib/api'
import type { ToastTone } from './ui/ToastViewport'
import { RecoveryCodesModal } from './ui/RecoveryCodesModal'
import { DisclosurePanel } from './ui/DisclosurePanel'
import { PasswordEntryModal } from './ui/PasswordEntryModal'
import { getErrorMessage } from '../lib/errors'
import { useAppUi } from '../contexts/AppContext'
import { buildMutationSuccessToast } from '../lib/mutationToast'
import { Button } from './ui/Button'
import { AlertBanner } from './ui/AlertBanner'
import { FormField } from './ui/FormField'
import { focusFirstInvalidField } from './ui/formValidation'
import { ModalActions } from './ui/ModalActions'
import { BottomSheet } from './ui/BottomSheet'
import { SecurityQuestionSetup } from './SecurityQuestionSetup'

interface TwoFactorSectionProps {
  hideSensitive: boolean
  /** Turning two-factor on signs every other device out. */
  onSessionsRevoked?: () => void
  onToast?: (message: string, title?: string, tone?: ToastTone) => void
}

export const TwoFactorSection: React.FC<TwoFactorSectionProps> = ({ hideSensitive, onSessionsRevoked, onToast: onToastProp }) => {
  // Settings mounts this without a callback; fall back to the app's toast so results are never dropped.
  const { showToast } = useAppUi()
  const onToast = onToastProp ?? showToast
  const [open, setOpen] = useState(false)
  const [enabled, setEnabled] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  // Setup-in-progress state (between "start setup" and a confirmed code)
  const [setupSecret, setSetupSecret] = useState<string | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null)
  const [setupCode, setSetupCode] = useState('')
  const [setupBusy, setSetupBusy] = useState(false)
  const [setupError, setSetupError] = useState<string | null>(null)

  // One-time reveal of newly (re)generated recovery codes
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null)
  const [showRegenerateModal, setShowRegenerateModal] = useState(false)
  const [showRecoveryQuestions, setShowRecoveryQuestions] = useState(false)

  // Disable flow
  const [showDisableForm, setShowDisableForm] = useState(false)
  const [disablePassword, setDisablePassword] = useState('')
  const [disableCode, setDisableCode] = useState('')
  const [disableBusy, setDisableBusy] = useState(false)
  const [disableErrors, setDisableErrors] = useState<Record<string, string>>({})

  const loadStatus = async (isCancelled?: () => boolean) => {
    try {
      const status = await api.getTwoFactorStatus()
      if (isCancelled?.()) return
      setEnabled(status.enabled)
      setLoadFailed(false)
    } catch {
      if (isCancelled?.()) return
      setLoadFailed(true)
    } finally {
      if (!isCancelled?.()) setLoaded(true)
    }
  }

  useEffect(() => {
    let cancelled = false
    void loadStatus(() => cancelled)
    return () => { cancelled = true }
  }, [])

  const [showSetupPassword, setShowSetupPassword] = useState(false)

  useEffect(() => {
    if (!hideSensitive) return
    setSetupSecret(null)
    setQrDataUrl(null)
    setSetupCode('')
    setSetupError(null)
    setRecoveryCodes(null)
    setDisablePassword('')
    setDisableCode('')
    setDisableErrors({})
    setShowDisableForm(false)
    setShowSetupPassword(false)
    setShowRegenerateModal(false)
    setShowRecoveryQuestions(false)
  }, [hideSensitive])

  const handleStartSetup = async (password: string) => {
    if (hideSensitive) return
    setSetupBusy(true)
    try {
      const [{ secret, otpauthUri }, qrCode] = await Promise.all([api.setupTotp(password), import('qrcode')])
      setSetupSecret(secret)
      setQrDataUrl(await qrCode.default.toDataURL(otpauthUri))
    } catch (err: unknown) {
      onToast?.(getErrorMessage(err, 'Failed to start two-factor setup.'), 'Error', 'error')
      throw err
    } finally {
      setSetupBusy(false)
    }
  }

  const handleConfirmSetup = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (hideSensitive) return
    if (!setupCode.trim()) {
      setSetupError('Verification code is required.')
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setSetupError(null)
    setSetupBusy(true)
    try {
      const { recoveryCodes: codes } = await api.enableTotp(setupCode.trim())
      setEnabled(true)
      setSetupSecret(null)
      setQrDataUrl(null)
      setSetupCode('')
      setRecoveryCodes(codes)
      const copy = buildMutationSuccessToast({
        entity: 'Two-Factor Authentication',
        action: 'Enabled',
        message: 'Two-factor authentication was enabled. Other devices were logged out.',
      })
      onToast?.(copy.message, copy.title, copy.tone)
      onSessionsRevoked?.()
    } catch (err: unknown) {
      setSetupError(getErrorMessage(err, 'Invalid code.'))
    } finally {
      setSetupBusy(false)
    }
  }

  const handleCancelSetup = () => {
    setSetupSecret(null)
    setQrDataUrl(null)
    setSetupCode('')
    setSetupError(null)
  }

  const handleDisable = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (hideSensitive) return
    const newErrors: Record<string, string> = {}
    if (!disablePassword.trim()) newErrors.password = 'Password is required.'
    if (!disableCode.trim()) newErrors.code = 'Verification code is required.'
    if (Object.keys(newErrors).length > 0) {
      setDisableErrors(newErrors)
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setDisableErrors({})
    setDisableBusy(true)
    try {
      await api.disableTotp(disablePassword, disableCode)
      setEnabled(false)
      setShowDisableForm(false)
      setDisablePassword('')
      setDisableCode('')
      const copy = buildMutationSuccessToast({
        entity: 'Two-Factor Authentication',
        action: 'Disabled',
        message: 'Two-factor authentication was disabled.',
      })
      onToast?.(copy.message, copy.title, copy.tone)
    } catch (err: unknown) {
      const message = getErrorMessage(err, 'Failed to disable two-factor authentication.')
      setDisableErrors({ [/password/i.test(message) ? 'password' : 'code']: message })
    } finally {
      setDisableBusy(false)
    }
  }

  const handleRegenerateRecoveryCodes = async (password: string, code = '') => {
    if (hideSensitive) return
    try {
      const { recoveryCodes: codes } = await api.regenerateRecoveryCodes(password, code)
      setRecoveryCodes(codes)
    } catch (err: unknown) {
      onToast?.(getErrorMessage(err, 'Recovery codes could not be regenerated. Please try again.'), 'Regeneration failed', 'error')
      // Re-throw so the modal (PasswordEntryModal) can also handle the error state if needed
      throw err
    }
  }

  return (
    <>
    <DisclosurePanel
      open={open}
      onToggle={() => setOpen(o => !o)}
      icon={loaded && enabled ? <ShieldCheck className="text-emerald-500" /> : <ShieldOff className="text-muted-foreground" />}
      title="Two-Factor Authentication"
      status={(
        <span className={loaded && !loadFailed && enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}>
          {!loaded ? 'Checking…' : loadFailed ? 'Unavailable' : enabled ? 'Enabled' : 'Disabled'}
        </span>
      )}
    >
      {!loaded && (
        <p className="text-caption text-muted-foreground animate-pulse">Checking two-factor status…</p>
      )}

      {loaded && loadFailed && (
        <AlertBanner variant="error" className="[&>div]:flex-1">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <span className="min-w-0 flex-1">Could not check two-factor status.</span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => { setLoaded(false); setLoadFailed(false); void loadStatus() }}
              className="shrink-0"
            >
              Retry
            </Button>
          </div>
        </AlertBanner>
      )}

      {loaded && !loadFailed && enabled && !showDisableForm && (
        <div className="space-y-2">
          <Button
            variant="secondary"
            type="button"
            onClick={() => setShowRegenerateModal(true)}
            disabled={hideSensitive}
            className="w-full"
          >
            <KeyRound className="size-3.5" /> Regenerate recovery codes
          </Button>
          <Button
            variant="destructive"
            type="button"
            onClick={() => setShowDisableForm(true)}
            disabled={hideSensitive}
            className="w-full"
          >
            Disable two-factor authentication
          </Button>
        </div>
      )}

      {loaded && enabled && showDisableForm && !hideSensitive && (
        <form noValidate onSubmit={handleDisable} className="space-y-2.5">
          <FormField label="Current password" required error={disableErrors.password}>
            <Input
              type="password"
              value={disablePassword}
              onChange={e => { setDisablePassword(e.target.value); if (disableErrors.password) setDisableErrors(prev => ({ ...prev, password: '' })) }}
              autoComplete="current-password"
            />
          </FormField>
          <FormField label="Verification or recovery code" required error={disableErrors.code}>
            <Input
              type="text"
              inputMode="text"
              autoComplete="one-time-code"
              value={disableCode}
              onChange={e => { setDisableCode(e.target.value); if (disableErrors.code) setDisableErrors(prev => ({ ...prev, code: '' })) }}
            />
          </FormField>
          <ModalActions>
            <Button
              variant="secondary"
              type="button"
              onClick={() => { setShowDisableForm(false); setDisableErrors({}) }}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              type="submit"
              disabled={disableBusy}
              aria-busy={disableBusy}
              className="flex-1"
            >
              {disableBusy ? 'Disabling…' : 'Confirm disable'}
            </Button>
          </ModalActions>
        </form>
      )}

      {loaded && !loadFailed && !enabled && !setupSecret && (
        <Button
          variant="primary"
          type="button"
          onClick={() => setShowSetupPassword(true)}
          disabled={setupBusy || hideSensitive}
          title={hideSensitive ? 'Unhide balances to edit' : undefined}
          aria-busy={setupBusy}
          className="w-full"
        >
          {setupBusy ? (
            <div className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
          ) : (
            <ShieldCheck className="size-3.5" />
          )}
          Enable two-factor authentication
        </Button>
      )}

      {loaded && !enabled && setupSecret && !hideSensitive && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Scan the QR code in your authenticator app, then enter its 6-digit code.
          </p>
          {qrDataUrl && (
            <div className="flex justify-center bg-white rounded-xl p-3">
              <img src={qrDataUrl} alt="Two-factor setup QR code" className="size-40" />
            </div>
          )}
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground text-center">Can't scan? Enter this code manually:</p>
            <p className="text-xs font-mono text-center text-foreground break-all rounded-control bg-inset px-3 py-2">{setupSecret}</p>
          </div>
          <form noValidate onSubmit={handleConfirmSetup} className="space-y-2.5">
            <FormField
              label="Authenticator verification code"
              required
              error={setupError}
              errorClassName="text-center"
            >
              <Input
                type="text"
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                value={setupCode}
                onChange={e => { setSetupCode(e.target.value); if (setupError) setSetupError(null) }}
                className="text-center tracking-[0.3em]"
              />
            </FormField>
            <ModalActions>
              <Button
                variant="secondary"
                type="button"
                onClick={handleCancelSetup}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={setupBusy}
                aria-busy={setupBusy}
                className="flex-1"
              >
                {setupBusy ? 'Verifying…' : 'Confirm'}
              </Button>
            </ModalActions>
          </form>
        </div>
      )}

      {loaded && !loadFailed && !hideSensitive && (
        <div className="mt-3 flex justify-end">
          <Button variant="secondary" onClick={() => setShowRecoveryQuestions(true)}>Change recovery questions</Button>
        </div>
      )}
    </DisclosurePanel>
      {!hideSensitive && showRecoveryQuestions && (
        <BottomSheet isOpen title="Change recovery questions" onClose={() => setShowRecoveryQuestions(false)}>
          <SecurityQuestionSetup rotation={{ requireSecondFactor: enabled }} onComplete={() => {
            setShowRecoveryQuestions(false)
            onToast('Your recovery questions were updated.', 'Recovery questions', 'success')
          }} />
        </BottomSheet>
      )}
      {!hideSensitive && recoveryCodes && <RecoveryCodesModal
        isOpen
        codes={recoveryCodes}
        onAcknowledge={() => setRecoveryCodes(null)}
      />}

      {!hideSensitive && <PasswordEntryModal
        isOpen={showSetupPassword}
        title="Confirm two-factor setup"
        description="Turning this on logs out your other devices. Enter your password to continue."
        onClose={() => setShowSetupPassword(false)}
        onSubmit={handleStartSetup}
      />}
      {!hideSensitive && <PasswordEntryModal
        requireSecondFactor
        isOpen={showRegenerateModal}
        title="Regenerate recovery codes"
        description="Your existing recovery codes will stop working. Confirm your password and a verification or recovery code to generate a new set."
        confirmText="Regenerate"
        onClose={() => setShowRegenerateModal(false)}
        onSubmit={handleRegenerateRecoveryCodes}
      />}
    </>
  )
}
