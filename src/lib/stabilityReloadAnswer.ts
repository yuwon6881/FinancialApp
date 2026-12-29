import type { StabilityReloadAnswer, StabilityReloadIntent } from '../types'
import { DEFAULT_STABILITY_REPAYMENT_CYCLES } from './stabilityRecoveryConstants'

export const RELOAD_ANSWER_MISSING = 'Choose whether you will put this money back.'

/** The answer as a payment carries it, or undefined while the question is still open. */
export function reloadAnswer(
  intent: StabilityReloadIntent | undefined,
  repaymentCycles?: number | null,
): StabilityReloadAnswer | undefined {
  if (intent === 'NotRequired') return { stabilityReloadIntent: intent }
  if (intent !== 'Required') return undefined
  return { stabilityReloadIntent: intent, stabilityRepaymentCycles: repaymentCycles ?? DEFAULT_STABILITY_REPAYMENT_CYCLES }
}

/** Reads the answer back out of a queued change, which holds whatever was stored on the device. */
export function storedReloadAnswer(value: unknown): StabilityReloadAnswer | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { stabilityReloadIntent: intent, stabilityRepaymentCycles: cycles } = value as Record<string, unknown>
  return intent === 'Required' || intent === 'NotRequired'
    ? reloadAnswer(intent, typeof cycles === 'number' ? cycles : null)
    : undefined
}
