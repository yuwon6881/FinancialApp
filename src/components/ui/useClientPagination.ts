import { useContext, useEffect, useMemo, useRef, useState } from 'react'

import { HighlightNavigationContext } from './highlightNavigationContext'

export function useClientPagination(totalItems: number, pageSize = 9, revealIndex = -1, highlightedIndex = -1) {
  const highlightRevision = useContext(HighlightNavigationContext)?.revision
  const previousRevealIndex = useRef<number | null>(null)
  const [page, setPage] = useState(1)
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))

  useEffect(() => {
    setPage(current => Math.min(current, totalPages))
  }, [totalPages])

  useEffect(() => {
    const revealChanged = previousRevealIndex.current !== revealIndex
    previousRevealIndex.current = revealIndex
    if (highlightedIndex >= 0) setPage(Math.floor(highlightedIndex / pageSize) + 1)
    else if (revealChanged && revealIndex >= 0) setPage(Math.floor(revealIndex / pageSize) + 1)
  }, [pageSize, revealIndex, highlightedIndex, highlightRevision])

  return useMemo(() => ({
    page,
    setPage,
    pageSize,
    totalPages,
    start: (page - 1) * pageSize,
    end: page * pageSize,
  }), [page, pageSize, totalPages])
}
