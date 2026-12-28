import { AlertTriangle, Check, Plus, X } from 'lucide-react'
import type { ScanNote } from '../../lib/investmentScanReview'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'

/**
 * What a scan filled in and what it could not settle, in one place above the fields. The colour
 * stays in the icon's well: amber while something needs a look, green once nothing does.
 */
export function ScanReviewCard({ title, notes, addLabel, onAddInvestment, onDismiss }: {
  title: string
  notes: ScanNote[]
  addLabel?: string
  onAddInvestment?: () => void
  onDismiss: () => void
}) {
  const settled = notes.length === 0
  return (
    <section aria-label="Scan result" className="rounded-control inset-group">
      <div className="flex items-start gap-3 py-3 pl-3.5 pr-1.5">
        <span aria-hidden="true" className={cn('grid size-8 shrink-0 place-items-center rounded-full', settled
          ? 'bg-emerald-500/12 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
          : 'bg-amber-500/12 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400')}>
          {settled ? <Check className="size-4" /> : <AlertTriangle className="size-4" />}
        </span>
        <div role="status" aria-live="polite" className="min-w-0 flex-1">
          <p className="text-body font-semibold text-foreground">{title}</p>
          <p className="mt-0.5 text-caption text-muted-foreground">
            {settled
              ? 'Compare it with your record, then save.'
              : notes.length === 1 ? 'One thing to check before you save.' : `${notes.length} things to check before you save.`}
          </p>
        </div>
        <IconButton type="button" label="Dismiss scan result" onClick={onDismiss} className="-my-1.5 shrink-0 text-muted-foreground">
          <X className="size-4" aria-hidden="true" />
        </IconButton>
      </div>
      {!settled && (
        <ul className="mx-3.5 divide-y divide-foreground/10 border-t border-foreground/10">
          {notes.map(note => (
            <li key={note.id} className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 py-2.5 text-caption text-foreground">
              <span className="min-w-0 flex-1 basis-56 break-words text-pretty">{note.text}</span>
              {note.offersInvestment && onAddInvestment && (
                <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={onAddInvestment}>
                  <Plus className="size-4" aria-hidden="true" /> {addLabel}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
