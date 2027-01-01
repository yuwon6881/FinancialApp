import { Suspense, useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { APP_CONTEXT_WILL_CHANGE_EVENT } from '../../lib/appLocation'
import { lazyScreen } from '../../lib/lazyScreen'
import { lockBodyScroll, unlockBodyScroll } from '../../lib/scrollLock'
import { isSearchShortcut } from '../../lib/search/searchShortcut'
import { useModalHistory } from '../../lib/useModalHistory'
import { MissingSheet } from '../MissingScreen'
import type { GlobalSearchProps } from './GlobalSearch'
import { GlobalSearchLoading } from './GlobalSearchLoading'
import { loadGlobalSearch } from './globalSearchPreload'

const GlobalSearch = lazyScreen(() => loadGlobalSearch().then(module => ({ default: module.GlobalSearch })), MissingSheet)

export interface GlobalSearchHostProps extends Omit<
  GlobalSearchProps, 'initialQuery' | 'isReplacingShell' | 'isNewestModal' | 'onShown' | 'onClose'
> {
  onClose: () => void
}

/**
 * Everything about search being open that holds whether its module has arrived or not: the page
 * behind stays still, Back, Escape and the shortcut close it, and focus returns to what opened it.
 */
export function GlobalSearchHost({ isOpen, onClose, ...search }: GlobalSearchHostProps) {
  // Kept after the first opening so it can be seen leaving. Before that there is nothing to mount.
  const [hasOpened, setHasOpened] = useState(isOpen)
  if (isOpen && !hasOpened) setHasOpened(true)
  // What was typed into the shell. Null while search opened straight away, with no shell to replace.
  const [typedEarly, setTypedEarly] = useState<string | null>(null)
  if (!isOpen && typedEarly !== null) setTypedEarly(null)

  const openerRef = useRef<HTMLElement | null>(null)
  const isClosingRef = useRef(false)

  const close = useCallback((shouldReturnFocus = true) => {
    // Going to another page closes search on the way, after it has already been told to close.
    if (isClosingRef.current) return
    isClosingRef.current = true
    const opener = openerRef.current
    openerRef.current = null
    onClose()
    if (shouldReturnFocus && opener?.isConnected) opener.focus({ preventScroll: true })
    // The field is still there for the length of the fade, and would hold a phone's keyboard up.
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }, [onClose])

  const isNewestModal = useModalHistory(isOpen, close)

  const rememberOpener = useCallback(() => {
    if (!openerRef.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      openerRef.current = document.activeElement
    }
  }, [])
  const showShell = useCallback(() => {
    rememberOpener()
    setTypedEarly(typed => typed ?? '')
  }, [rememberOpener])

  useEffect(() => {
    if (!isOpen) return
    isClosingRef.current = false
    lockBodyScroll()
    return () => unlockBodyScroll()
  }, [isOpen])

  // Bound to the document, not to the panel, whose own handlers only hear a key pressed while focus
  // is inside it. A modal has to close on Escape whatever has focus. The shortcut that opened search
  // closes it the same way.
  const closeOnKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !isNewestModal()) return
    if (event.key !== 'Escape' && !isSearchShortcut(event)) return
    event.preventDefault()
    close()
  })
  const closeForContextChange = useEffectEvent(() => close(false))
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (event: KeyboardEvent) => closeOnKey(event)
    const onContextChange = () => closeForContextChange()
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener(APP_CONTEXT_WILL_CHANGE_EVENT, onContextChange)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener(APP_CONTEXT_WILL_CHANGE_EVENT, onContextChange)
    }
  }, [isOpen])

  if (!hasOpened) return null
  return (
    <Suspense fallback={isOpen && (
      <GlobalSearchLoading query={typedEarly ?? ''} onQueryChange={setTypedEarly} onDismiss={close} onShown={showShell} />
    )}>
      <GlobalSearch
        {...search}
        isOpen={isOpen}
        onClose={close}
        onShown={rememberOpener}
        initialQuery={typedEarly ?? ''}
        isReplacingShell={typedEarly !== null}
        isNewestModal={isNewestModal}
      />
    </Suspense>
  )
}
