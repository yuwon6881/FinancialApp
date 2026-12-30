import { Input } from '../ui/Input'
import { Target } from 'lucide-react'
import { SwitchTrack } from '../ui/PillSwitch'
import { cn } from '../../lib/utils'
import { MAX_NAME_LENGTH } from '../../lib/nameLimits'
import type { ChangeEvent, FormEvent } from 'react'
import { CustomSelect } from '../ui/CustomSelect'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { FormField } from '../ui/FormField'
import { Button } from '../ui/Button'
import { ModalActions } from '../ui/ModalActions'

interface WishlistItemFormProps {
  mode: 'add' | 'edit'
  currency: string
  name: string
  price: string
  priority: string
  isActive: boolean
  errors: Record<string, string>
  onNameChange: (value: string) => void
  onPriceChange: (event: ChangeEvent<HTMLInputElement>) => void
  onPriorityChange: (value: string) => void
  onActiveChange: (value: boolean) => void
  onClearError: (field: string) => void
  onCancel: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  mutationBlocked?: boolean
  securityPending?: boolean
}

export function WishlistItemForm(props: WishlistItemFormProps) {
  const isAdd = props.mode === 'add'
  const mutationBlocked = props.mutationBlocked ?? false
  return (
    <form noValidate onSubmit={props.onSubmit} className="space-y-4 text-xs font-semibold">
      {props.securityPending && mutationBlocked && (
        <p className="rounded-control inset-group px-3 py-2 text-sm text-muted-foreground" role="status">
          Finishing security check… You can fill this form in, but saving is temporarily disabled.
        </p>
      )}
      <FormField label="Reward name" required error={props.errors.name}>
        <Input
          type="text"
          value={props.name}
          onChange={event => {
            props.onNameChange(event.target.value)
            props.onClearError('name')
          }}
          maxLength={MAX_NAME_LENGTH}
          className="font-medium"
        />
      </FormField>

      <div className="grid grid-cols-2 gap-4">
        <FormField label={`Price (${props.currency})`} required error={props.errors.price}>
          <SmartAmountInput
            type="text"
            value={props.price}
            onChange={event => {
              props.onPriceChange(event)
              props.onClearError('price')
            }}
            placeholder={isAdd ? '0.00' : undefined}
            className="font-medium [appearance:textfield]"
          />
        </FormField>
        <FormField label="Priority">
          <CustomSelect
            ariaLabel="Reward priority"
            value={props.priority}
            onChange={props.onPriorityChange}
            options={['High', 'Medium', 'Low'].map(value => ({ value, label: value }))}
            className="w-full"
          />
        </FormField>
      </div>

      {/* The whole card is the switch: a bare checkbox read as fine print for what is really the
          one choice that decides which reward the free Rewards balance is shown against. */}
      <Button
        variant="tertiary"
        role="switch"
        aria-checked={props.isActive}
        aria-describedby={`wishlist-focus-hint-${props.mode}`}
        onClick={() => props.onActiveChange(!props.isActive)}
        className={cn(
          'h-auto w-full justify-start gap-3 rounded-control border p-3 text-left active:scale-[0.99]',
          props.isActive
            ? 'border-primary/60 bg-primary/10 hover:bg-primary/15'
            : 'border-border/80 hover:bg-surface-2',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'grid size-9 shrink-0 place-items-center rounded-full transition-colors',
            props.isActive ? 'bg-primary text-primary-foreground' : 'bg-surface-2 text-muted-foreground',
          )}
        >
          <Target className="size-4" />
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span className="block text-label font-semibold text-foreground">Make this my focus</span>
          <span id={`wishlist-focus-hint-${props.mode}`} className="block text-caption font-normal text-muted-foreground">
            {props.isActive
              ? 'Featured as your current goal and listed first. Only one reward is in focus at a time.'
              : 'Feature it as the reward you are saving toward next.'}
          </span>
        </span>
        <SwitchTrack checked={props.isActive} />
      </Button>

      <ModalActions className="border-t border-border pt-4 mt-6">
        <Button variant="secondary" type="button" onClick={props.onCancel} className="rounded-xl py-2.5">
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={mutationBlocked}
          title={props.securityPending && mutationBlocked ? 'Finishing security check…' : mutationBlocked ? 'Reveal sensitive data before saving' : undefined}
          
        >
          {isAdd ? 'Add Reward' : 'Save Changes'}
        </Button>
      </ModalActions>
    </form>
  )
}
