import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import { FormField } from '../ui/FormField'
import { ModalActions } from '../ui/ModalActions'
import { MutationButtonContent } from '../ui/MutationButtonContent'

/** The two-column field grid every investment form lays its fields on. */
export function FormGrid({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-4 sm:grid-cols-2">{children}</div>
}

export function Field({ label, hint, error, className = '', required, children }: {
  label: ReactNode
  hint?: string
  error?: string
  className?: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <FormField label={label} hint={hint} error={error} required={required} className={className} hintClassName="text-caption font-normal">
      {children}
    </FormField>
  )
}

export function FormActions({ busy, onCancel, submitLabel, disabled }: {
  busy: boolean
  onCancel: () => void
  submitLabel: string
  disabled?: boolean
}) {
  return (
    <ModalActions className="border-t border-border pt-4">
      <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={busy || disabled} aria-busy={busy}>
        <MutationButtonContent state={busy ? 'saving' : null} entityLabel={submitLabel.toLocaleLowerCase()} idleLabel={submitLabel} />
      </Button>
    </ModalActions>
  )
}
