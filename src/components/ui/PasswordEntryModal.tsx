import { Input } from './Input'
import React, { useRef, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { BottomSheet } from './BottomSheet'
import { getErrorMessage } from '../../lib/errors'
import { Button } from './Button'
import { FormField } from './FormField'
import { focusFirstInvalidField } from './formValidation'
import { ModalActions } from './ModalActions'

interface PasswordEntryModalProps {
  isOpen: boolean
  title: string
  description?: string
  confirmText?: string
  onClose: () => void
  requireSecondFactor?: boolean
  onSubmit: (password: string, code?: string) => Promise<void>
}

// Themed replacement for window.prompt() when a flow just needs the account password
// re-entered to authorize a sensitive action (e.g. regenerating recovery codes).
export const PasswordEntryModal: React.FC<PasswordEntryModalProps> = ({
  isOpen, title, description, confirmText = 'Confirm', requireSecondFactor = false, onClose, onSubmit
}) => {
  const passwordInput = useRef<HTMLInputElement>(null)
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const handleClose = () => {
    setPassword('')
    setCode('')
    setError(null)
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!password.trim()) {
      setError('Password is required.')
      focusFirstInvalidField(e.currentTarget)
      return
    }
    if (requireSecondFactor && !code.trim()) {
      setError('Enter a verification or recovery code.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (requireSecondFactor) await onSubmit(password, code.trim())
      else await onSubmit(password)
      setPassword('')
      setCode('')
      onClose()
    } catch (err: unknown) {
      setError(getErrorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={handleClose}
      initialFocusRef={passwordInput}
      maxWidthClassName="max-w-sm"
      description={description}
      title={
        <div className="flex items-center gap-2 text-accent-ink">
          <span className="p-1.5 rounded-lg bg-primary/10 text-accent-ink">
            <KeyRound className="size-5" />
          </span>
          <span>{title}</span>
        </div>
      }
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-3 -mt-2">
        <FormField label="Password" required error={error}>
          <Input
            type="password"
            autoComplete="current-password"
            ref={passwordInput}
            placeholder="Password"
            value={password}
            onChange={e => { setPassword(e.target.value); if (error) setError(null) }}
          />
        </FormField>
        {requireSecondFactor && (
          <FormField label="Verification or recovery code" required>
            <Input value={code} onChange={event => setCode(event.target.value)} autoComplete="one-time-code" />
          </FormField>
        )}
        <ModalActions>
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            className="rounded-xl"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={busy}
            className="rounded-xl"
          >
            {busy ? 'Please wait...' : confirmText}
          </Button>
        </ModalActions>
      </form>
    </BottomSheet>
  )
}
