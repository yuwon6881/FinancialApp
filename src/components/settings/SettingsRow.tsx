import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { panelClass } from '../ui/panelStyles'

interface SettingsRowProps {
  icon: ReactNode
  title: string
  description?: string
  hint?: ReactNode
  control: ReactNode
}

/**
 * One setting: icon, name, at most one line of explanation, and its control on the trailing edge.
 * Every preferences card uses it, so names and controls line up from card to card.
 */
export function SettingsRow({ icon, title, description, hint, control }: SettingsRowProps) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="shrink-0 text-muted-foreground" aria-hidden="true">{icon}</span>
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex items-center gap-1 text-body font-medium text-foreground">{title}{hint}</span>
          {description && <span className="text-caption text-muted-foreground">{description}</span>}
        </span>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-1.5">
        {control}
      </div>
    </div>
  )
}

interface SettingsCardProps {
  headingId: string
  title: string
  children: ReactNode
  className?: string
}

/** The shell of a preferences card. Cards side by side share their padding and heading line. */
export function SettingsCard({ headingId, title, children, className }: SettingsCardProps) {
  return (
    <section aria-labelledby={headingId} className={cn(panelClass, 'space-y-3 p-4 sm:p-5', className)}>
      <h3 id={headingId} className="border-b border-border/60 pb-3 text-subsection text-foreground">{title}</h3>
      {children}
    </section>
  )
}
