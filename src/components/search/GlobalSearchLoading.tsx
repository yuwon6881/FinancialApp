import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Skeleton } from '../ui/Skeleton'
import { SearchField, SearchFooter } from './SearchShellParts'
import { searchPanelClass, searchScrimClass } from './searchShellStyles'

interface GlobalSearchLoadingProps {
  query: string
  onQueryChange: (query: string) => void
  onDismiss: () => void
  /** Called before this takes focus, so whatever had it can have it back. */
  onShown: () => void
}

/**
 * Shown while the search module is still arriving. A `null` fallback made the trigger look broken:
 * the button pressed, nothing appeared, and the user pressed it again. This paints the overlay's
 * own shell immediately, with a field that already takes typing, and search carries on from there.
 */
export function GlobalSearchLoading({ query, onQueryChange, onDismiss, onShown }: GlobalSearchLoadingProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const onShownRef = useRef(onShown)
  useEffect(() => {
    onShownRef.current()
    inputRef.current?.focus({ preventScroll: true })
  }, [])

  return createPortal(
    <div
      className={`${searchScrimClass} animate-in fade-in duration-150`}
      onClick={event => { if (event.target === event.currentTarget) onDismiss() }}
    >
      <div role="dialog" aria-modal="true" aria-label="Search" aria-busy="true" className={searchPanelClass}>
        <SearchField ref={inputRef} value={query} onChange={event => onQueryChange(event.target.value)} />
        <div className="space-y-2 p-3">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-2/3 rounded-xl" />
        </div>
        <SearchFooter status="Opening search…" />
      </div>
    </div>,
    document.body,
  )
}
