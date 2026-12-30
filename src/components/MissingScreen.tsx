import { useEffect, useEffectEvent } from 'react'
import { RotateCw } from 'lucide-react'
import { useAppUi } from '../contexts/AppContext'
import { moveToNewestVersion, openNewestVersion } from '../lib/appUpdate'
import { retryFailedScreens } from '../lib/lazyScreen'
import { hasUnsavedWork } from '../lib/pageIdle'

/** A check that takes longer than this is worth a word; a quick one only the outcome. */
const SAY_SO_AFTER_MS = 600

interface MissingSheetProps {
  isOpen?: boolean
  onClose: () => void
  /** Ask AI alone: drops the question it was opened with, so it is not asked at some later opening. */
  onInvocationConsumed?: () => void
}

/**
 * Stands in for a sheet or dialog whose file could not be fetched. It closes again, so whatever is
 * open or typed behind it stays as it is, and the app moves to the version that has the file.
 */
export function MissingSheet({ isOpen = true, onClose, onInvocationConsumed }: MissingSheetProps) {
  const { showToast } = useAppUi()
  const explain = useEffectEvent(async () => {
    onInvocationConsumed?.()
    onClose()
    if (!navigator.onLine) {
      showToast('This needs an internet connection. Reconnect, then open it again.', 'You are offline', 'warning')
      return
    }
    const slow = window.setTimeout(() => showToast('Getting it now.', 'One moment', 'info'), SAY_SO_AFTER_MS)
    const update = await moveToNewestVersion(() => !hasUnsavedWork())
    window.clearTimeout(slow)
    if (update === 'opening') return
    const reload = { label: 'Reload', icon: RotateCw, onAction: () => { void openNewestVersion() } }
    if (update === 'ready') {
      showToast('Save your entry, then reload.', 'Update ready', 'info', reload)
      return
    }
    showToast('Check your connection, then reload.', 'That did not load', 'warning', reload)
    retryFailedScreens()
  })
  useEffect(() => {
    if (isOpen) void explain()
  }, [isOpen])
  return null
}

/** Stands in for a part the page can do without until the next version opens. */
export const MissingPart = () => null
