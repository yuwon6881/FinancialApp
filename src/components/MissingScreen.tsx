import { useEffect, useEffectEvent } from 'react'
import { RotateCw } from 'lucide-react'
import { useAppUi } from '../contexts/AppContext'
import { moveToNewestVersion, openNewestVersion } from '../lib/appUpdate'
import { retryFailedScreens } from '../lib/lazyScreen'
import { hasUnsavedWork } from '../lib/pageIdle'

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
    showToast('This is not on your device yet. Getting it now.', 'One moment', 'info')
    const update = await moveToNewestVersion(() => !hasUnsavedWork())
    if (update === 'opening') return
    if (update === 'ready') {
      showToast('Save what you are typing, then reload to open it.', 'Update ready', 'info', {
        label: 'Reload',
        icon: RotateCw,
        onAction: () => { void openNewestVersion() },
      })
      return
    }
    showToast('Check your connection, then open it again.', 'That did not load', 'warning')
    retryFailedScreens()
  })
  useEffect(() => {
    if (isOpen) void explain()
  }, [isOpen])
  return null
}

/** Stands in for a part the page can do without until the next version opens. */
export const MissingPart = () => null
