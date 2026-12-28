import { useEffect, useEffectEvent } from 'react'
import { useAppUi } from '../contexts/AppContext'
import type { AiAssistantPanelProps } from './AiAssistantPanel'

/** Stands in for the assistant when it was never fetched and there is no connection to fetch it. */
export default function AskAiOffline({ isOpen, onClose, onInvocationConsumed }: AiAssistantPanelProps) {
  const { showToast } = useAppUi()
  const decline = useEffectEvent(() => {
    showToast('Ask AI needs an internet connection. Reconnect, then open it again.', 'You are offline', 'warning')
    onInvocationConsumed?.()
    onClose()
  })
  useEffect(() => {
    if (isOpen) decline()
  }, [isOpen])
  return null
}
