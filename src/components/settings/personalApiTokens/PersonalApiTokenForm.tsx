import { useState, type FormEvent } from 'react'
import { LineChart } from 'lucide-react'
import { Button } from '../../ui/Button'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { Input } from '../../ui/Input'
import { PasswordEntryModal } from '../../ui/PasswordEntryModal'
import { PillSwitch } from '../../ui/PillSwitch'
import type { NewTokenInput } from './usePersonalApiTokens'

const expiryOptions = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: 'never', label: 'Never' },
]

/**
 * The password is asked for in a sheet, not beside the name: a password field in the same form
 * made browsers fill the account username into the token name.
 */
export function PersonalApiTokenForm({ onCreate, onCancel }: {
  onCreate: (input: NewTokenInput, password: string) => Promise<void>
  onCancel?: () => void
}) {
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState('')
  const [expiry, setExpiry] = useState('90')
  const [canAddInvestmentActivity, setCanAddInvestmentActivity] = useState(false)
  const [confirming, setConfirming] = useState(false)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) {
      setNameError('Name the token after the agent that will use it.')
      return
    }
    setConfirming(true)
  }

  async function create(password: string) {
    await onCreate({
      name: name.trim(),
      expiresInDays: expiry === 'never' ? null : Number(expiry),
      canAddInvestmentActivity,
    }, password)
    setName('')
    setCanAddInvestmentActivity(false)
  }

  // The sheet sits outside the form: its own submit would otherwise bubble through the portal.
  return (
    <>
    <form onSubmit={submit} noValidate autoComplete="off" className="space-y-4" aria-label="New token">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <FormField label="Token name" required error={nameError || undefined}>
          <Input
            name="personal-api-token-name"
            value={name}
            onChange={event => { setName(event.target.value); if (nameError) setNameError('') }}
            maxLength={80}
            placeholder="e.g. Muse"
            autoComplete="off"
            data-1p-ignore
            data-lpignore="true"
          />
        </FormField>
        <FormField label="Expires after">
          <CustomSelect value={expiry} onChange={setExpiry} options={expiryOptions} />
        </FormField>
      </div>
      <div className="flex items-center gap-3 rounded-control inset-group p-3">
        <LineChart className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-caption font-semibold text-foreground">Change investment activity</p>
          <p className="text-caption text-muted-foreground">
            {canAddInvestmentActivity
              ? 'The agent can add, change and delete trades, dividends and investment cash, and add an investment you do not have yet. It can also read your reports.'
              : 'The agent can only read your reports. Switch on to let it add, change and delete investment activity.'}
          </p>
        </div>
        <PillSwitch checked={canAddInvestmentActivity} onChange={setCanAddInvestmentActivity} ariaLabel="Allow changing investment activity" />
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" disabled={!name.trim()}>Create token</Button>
      </div>
    </form>
    <PasswordEntryModal
      isOpen={confirming}
      title="Confirm it’s you"
      description="Enter your account password to create this token."
      confirmText="Create token"
      onClose={() => setConfirming(false)}
      onSubmit={create}
    />
    </>
  )
}
