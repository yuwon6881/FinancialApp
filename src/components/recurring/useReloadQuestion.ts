import { useCallback, useState } from 'react'
import { RELOAD_ANSWER_MISSING, reloadAnswer } from '../../lib/stabilityReloadAnswer'
import type { StabilityReloadIntent } from '../../types'

/**
 * "Will you put this back?" for a payment sheet. `asked` is true while the money comes out of the
 * Stability fund; then nothing may be recorded until `isOpen` clears.
 */
export function useReloadQuestion(asked: boolean) {
  const [intent, setIntent] = useState<StabilityReloadIntent>('Unanswered')
  const [repaymentCycles, setRepaymentCycles] = useState<number | null>(null)
  const [showError, setShowError] = useState(false)

  const answer = asked ? reloadAnswer(intent, repaymentCycles) : undefined
  const isOpen = asked && !answer
  const reset = useCallback(() => {
    setIntent('Unanswered')
    setRepaymentCycles(null)
    setShowError(false)
  }, [])

  return {
    asked,
    answer,
    isOpen,
    reset,
    demandAnswer: () => setShowError(true),
    card: {
      intent,
      repaymentCycles,
      error: showError && isOpen ? RELOAD_ANSWER_MISSING : undefined,
      onIntentChange: setIntent,
      onRepaymentCyclesChange: setRepaymentCycles,
    },
  }
}
