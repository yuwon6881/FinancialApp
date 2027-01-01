import { Undo2 } from 'lucide-react'
import { Button } from '../ui/Button'
import { formatBillDate } from './formatters'

/** Asks for a skipped bill again. The same button wherever a skipped bill is listed. */
export function UndoSkipButton({ name, dueDate, disabled, onClick }: {
  name: string
  dueDate: string
  /** Set while amounts are hidden, when no bill can be changed. */
  disabled: boolean
  onClick: () => void
}) {
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={onClick}
      disabled={disabled}
      aria-label={`Undo skip of ${name}, ${formatBillDate(dueDate)}`}
      title={disabled ? 'Show sensitive information to change bills' : 'Ask for this bill again'}
      className="shrink-0 gap-1.5"
    >
      <Undo2 className="size-3.5" aria-hidden="true" />
      Undo skip
    </Button>
  )
}
