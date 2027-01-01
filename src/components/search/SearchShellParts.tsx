import { forwardRef, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Input, type InputProps } from '../ui/Input'
import { cn } from '../../lib/utils'

/**
 * The head of the panel. The field spans all of it with the magnifier inside, rather than a
 * borderless input beside a free-standing icon: the gutter the icon kept read as dead space on a
 * phone, and Night's field well showed through as a box inside the row.
 */
export const SearchField = forwardRef<HTMLInputElement, InputProps & { children?: ReactNode }>(
  ({ children, className, ...props }, ref) => (
    <div className="border-b border-border/60 p-3">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 z-10 size-4.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          ref={ref}
          type="text"
          role="combobox"
          placeholder="Search everything…"
          // Named for what it is, not for what the trigger does: the header control keeps
          // "Search your records", and two controls answering to one name is a maze.
          aria-label="Search query"
          aria-autocomplete="list"
          aria-expanded={false}
          autoComplete="off"
          enterKeyHint="go"
          controlSize="lg"
          className={cn('pl-11', className)}
          {...props}
        />
        {children}
      </div>
    </div>
  ),
)
SearchField.displayName = 'SearchField'

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-medium">{children}</kbd>
)

/** The foot of the panel, with what search has to say for itself on the right. */
export function SearchFooter({ status }: { status: string }) {
  return (
    <div className="flex items-center justify-between border-t border-border/60 px-4 py-2.5 text-caption text-muted-foreground select-none">
      {/* Keyboard hints only where there is a keyboard to use them. */}
      <span className="hidden items-center gap-3 sm:flex">
        <span><Key>↑↓</Key> Move</span>
        <span><Key>↵</Key> Open</span>
        <span><Key>esc</Key> Close</span>
      </span>
      <span role="status" aria-atomic="true" className="ml-auto font-semibold text-foreground/75">{status}</span>
    </div>
  )
}
