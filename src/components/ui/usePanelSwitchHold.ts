import { useCallback, useRef, useState } from 'react'

/**
 * Keeps the page where it is when a tab swaps its panel for a shorter (or still-loading) one.
 * Without it the document shrinks under the reader, the browser clamps the scroll position, and
 * the page appears to jump up. The panel area keeps at least the height that reaches the bottom
 * of the viewport from where it starts, so the tab row stays exactly where it was clicked.
 *
 * When the tab row is pinned (`stickyRef`) and the reader has scrolled past the panel's top, the
 * new panel would otherwise open somewhere in its middle, so the page first moves back to put
 * the panel's top directly under the pinned row. The row itself does not move.
 */
export function usePanelSwitchHold<T>(onChange: (value: T) => void) {
  const areaRef = useRef<HTMLDivElement | null>(null)
  const stickyRef = useRef<HTMLDivElement | null>(null)
  const [minHeight, setMinHeight] = useState<number | undefined>(undefined)
  const change = useCallback((value: T) => {
    const area = areaRef.current
    if (area) {
      const pinnedBottom = stickyRef.current?.getBoundingClientRect().bottom
      const top = area.getBoundingClientRect().top
      // A content swap, not a journey: jump instantly so the new panel simply appears in place.
      if (pinnedBottom !== undefined && top < pinnedBottom) window.scrollBy({ top: top - pinnedBottom, behavior: 'instant' })
      setMinHeight(Math.max(0, Math.ceil(window.innerHeight - area.getBoundingClientRect().top)))
    }
    onChange(value)
  }, [onChange])
  return { areaRef, stickyRef, style: minHeight === undefined ? undefined : { minHeight }, change }
}
