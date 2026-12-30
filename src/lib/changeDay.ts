import { financialDate } from './financialDate'
import type { QueuedOp } from './outboxTypes'

/**
 * The day a queued change was made, which can be days before it is sent. An Undo carries the day of
 * the change it takes back, so what came due in between is due again.
 */
export function changeDay({ createdAt, payload }: Pick<QueuedOp, 'createdAt' | 'payload'>): string | undefined {
  if (typeof payload?.madeOn === 'string') return payload.madeOn
  return Number.isFinite(createdAt) ? financialDate(new Date(createdAt)) : undefined
}
