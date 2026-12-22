import React from 'react'
import { m } from 'framer-motion'
import { Button } from '../ui/Button'
import { SPRING } from '../../lib/animations'
import { cn } from '../../lib/utils'
import { hubEntries, landingInEntry, type Destination, type HubSection } from './navModel'

interface HubNavProps {
  destination: Destination
  activeSectionId: string | null
  onSelect: (section: HubSection) => void
  /** Per-section counts, e.g. drafts waiting in Review. */
  counts?: Partial<Record<string, number>>
  /** Sections to leave out, e.g. Review while there is nothing to review. */
  hidden?: readonly string[]
  className?: string
}

/**
 * The segmented row at the top of a destination with sections: Budget · Bills · Savings,
 * Accounts · Investments · Vault. These are places, not panels of one page, so it is a `nav` of
 * buttons marked with `aria-current` rather than a tablist.
 *
 * An entry holding several sections opens on the one last visited, and a quieter row beside it
 * (beneath it on a phone) switches between them. Both rows live here, outside the page they
 * choose, so focus and the selection markers survive the page being replaced.
 */
export const HubNav: React.FC<HubNavProps> = ({ destination, activeSectionId, onSelect, counts, hidden, className }) => {
  const entries = hubEntries(destination, hidden)
  if (entries.length < 2) return null
  const activeEntry = entries.find(entry => entry.sections.some(section => section.id === activeSectionId))
  const siblings = activeEntry && activeEntry.sections.length > 1 ? activeEntry.sections : null

  return (
    <div className={cn('flex min-w-0 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-3', className)}>
      <nav aria-label={`${destination.label} sections`} className="-mx-4 min-w-0 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
        <div className="inline-flex items-center gap-0.5 rounded-full bg-surface-2 p-1 dark:bg-surface-2">
          {entries.map(entry => {
            const active = entry === activeEntry
            const count = entry.sections.reduce((total, section) => total + (counts?.[section.id] ?? 0), 0)
            return (
              <Button
                key={entry.id}
                variant="tertiary"
                size="sm"
                type="button"
                // The page itself is named by the inner row when there is one.
                aria-current={active ? (siblings ? 'true' : 'page') : undefined}
                onClick={() => { if (!active) onSelect(landingInEntry(destination.id, entry)) }}
                className={cn(
                  'relative isolate shrink-0 px-4 hover:bg-transparent',
                  active ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {active && (
                  <m.span
                    layoutId={`hub-${destination.id}`}
                    transition={SPRING.snappy}
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 rounded-full bg-card shadow-xs ring-1 ring-border/60 dark:bg-surface-3 dark:ring-0"
                  />
                )}
                {entry.label}
                {count > 0 && (
                  <span className="min-w-5 rounded-full bg-primary/14 px-1.5 text-center text-caption font-semibold text-accent-ink">{count}</span>
                )}
              </Button>
            )
          })}
        </div>
      </nav>

      {siblings && activeEntry && (
        <nav
          key={activeEntry.id}
          aria-label={`${activeEntry.label} pages`}
          className="flex min-w-0 flex-wrap items-center gap-x-1 sm:border-l sm:border-border/70 sm:pl-3"
        >
          {siblings.map(section => {
            const active = section.id === activeSectionId
            return (
              <Button
                key={section.id}
                variant="tertiary"
                size="sm"
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => { if (!active) onSelect(section) }}
                className={cn(
                  'relative shrink-0 px-3 hover:bg-transparent',
                  active ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {section.label}
                {active && (
                  <m.span
                    layoutId={`hub-${destination.id}-${activeEntry.id}`}
                    transition={SPRING.snappy}
                    aria-hidden="true"
                    className="absolute inset-x-3 bottom-1 h-0.5 rounded-full bg-primary"
                  />
                )}
              </Button>
            )
          })}
        </nav>
      )}
    </div>
  )
}
