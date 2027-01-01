import { useCallback, useEffect, useId, useRef } from 'react'
import { hasUserActivation } from './userActivation'

/** Every modal on screen, newest last. Only the newest answers Back, Escape and Tab. */
const openModalIds: string[] = []
let suppressModalPopState = false

/**
 * Lets browser Back close a modal: an entry is put on the history stack while it is open, and taken
 * off again when it closes some other way. Returns whether this modal is the newest one open.
 */
export function useModalHistory(isOpen: boolean, onClose: () => void): () => boolean {
  const baseId = useId()
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])

  // useId() is stable for a given component instance, including across
  // React StrictMode's dev-only synchronous mount->cleanup->remount
  // double-invoke -- so it can't distinguish "my own pushed entry is still
  // on top" from "a different (remounted) effect run pushed an
  // identically-named entry". Suffix with a counter that increments on
  // every actual effect invocation instead, so each run gets a genuinely
  // unique id even when produced by the same component instance.
  const instanceCounterRef = useRef(0)
  const activeModalIdRef = useRef<string | null>(null)

  useEffect(() => {
    if (!isOpen) return

    const modalId = `modal-${baseId}-${++instanceCounterRef.current}`
    activeModalIdRef.current = modalId
    const entryBelow: unknown = window.history.state?.modalId
    if (typeof entryBelow === 'string' && !openModalIds.includes(entryBelow)) {
      // One modal handing over to the next, as Quick add does to Search: the entry on top belongs to
      // one that has just closed. Taking it over leaves one entry for the one modal open. A second on
      // top of it would stay behind, and Back would then do nothing the first time it was pressed.
      window.history.replaceState({ modalId }, '')
    } else if (hasUserActivation()) {
      // Push history only after user activation so Chrome does not mark the entry skippable.
      window.history.pushState({ modalId }, '')
    }
    openModalIds.push(modalId)

    const handlePopState = () => {
      if (suppressModalPopState || openModalIds.at(-1) !== modalId) return
      onCloseRef.current()
    }

    window.addEventListener('popstate', handlePopState)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      const stackIndex = openModalIds.lastIndexOf(modalId)
      if (stackIndex >= 0) openModalIds.splice(stackIndex, 1)
      if (activeModalIdRef.current === modalId) activeModalIdRef.current = null
      // Deferred to the next tick: under StrictMode's synchronous
      // mount->cleanup->remount double-invoke, calling history.back()
      // immediately here would race the *new* instance's pushState
      // (already issued by the time this runs). history.back() only
      // resolves asynchronously, so its popstate event could otherwise end
      // up delivered to the new instance's freshly-attached listener,
      // immediately closing a modal that just opened.
      window.setTimeout(() => {
        if (window.history.state?.modalId === modalId) {
          suppressModalPopState = true
          window.addEventListener('popstate', () => {
            window.setTimeout(() => { suppressModalPopState = false }, 0)
          }, { once: true, capture: true })
          window.history.back()
        }
      }, 0)
    }
  }, [isOpen, baseId])

  return useCallback(() => activeModalIdRef.current !== null && openModalIds.at(-1) === activeModalIdRef.current, [])
}
