import type { FinancialSetting } from '../types'
import type { OutboxPayload, QueuedOp } from './outboxTypes'

/**
 * What each settings write may change, by its target. The payload is not trusted for this: a budget
 * save's Undo once carried the whole setting, so undoing it also put back the cycle that was open
 * then, and showed one cycle's figures under another's name.
 */
const SETTING_WRITES: Record<string, readonly string[]> = {
  darkMode: ['darkMode'],
  hideSensitive: ['hideSensitive'],
  selectedPeriod: ['selectedMonth', 'selectedYear'],
  settings: ['targetStabilityFund', 'essentialsAlloc', 'growthAlloc', 'stabilityAlloc', 'rewardsAlloc', 'cycleDay', 'currency', 'stabilityOverflowRedirect'],
}

export function settingWrites(targetId: string, payload: object = {}): Partial<FinancialSetting> {
  const values = payload as Record<string, unknown>
  if (targetId === 'summarySeen') return typeof values.cycleKey === 'string' ? { lastSummaryCycleSeen: values.cycleKey } : {}
  return Object.fromEntries((SETTING_WRITES[targetId] ?? []).flatMap(key => values[key] === undefined ? [] : [[key, values[key]]]))
}

export function readSettingWriteValue(op: QueuedOp, key: keyof OutboxPayload): unknown {
  if (op.entity !== 'settings' || op.type !== 'update') return undefined
  return settingWrites(op.targetId, op.payload)[key as keyof FinancialSetting]
}

export function canReviewFailedOpWhileMasked(op: QueuedOp): boolean {
  return op.entity === 'settings' && op.type === 'update'
    && (op.targetId === 'darkMode' || (op.targetId === 'hideSensitive' && op.payload?.hideSensitive === true))
}

export function reconcileFinancialSetting(
  server: FinancialSetting,
  ops: QueuedOp[],
  failed: QueuedOp[],
  unconfirmed: Map<string, unknown>,
): FinancialSetting {
  let effective = projectFinancialSetting(server, ops)
  for (const [key, local] of unconfirmed) {
    const rejected = failed.some(op => Object.is(readSettingWriteValue(op, key), local))
      && !ops.some(op => Object.is(readSettingWriteValue(op, key), local))
    if (rejected || Object.is(server[key as keyof FinancialSetting], local)) {
      unconfirmed.delete(key)
    } else {
      effective = { ...effective, [key]: local }
    }
  }
  return effective
}

/**
 * A queued setting preference is the user's newest choice and must win over a
 * dashboard response that may have started before that write reached the
 * server. This is especially important during PWA startup, where the dashboard
 * refresh and outbox replay run concurrently.
 */
export function projectSettingPreference<T>(key: keyof OutboxPayload, serverValue: T, ops: ReadonlyArray<QueuedOp>): T {
  const latestPreferenceOp = ops.reduce<QueuedOp | undefined>((latest, op) => {
    if (op.entity !== 'settings' || op.type !== 'update') {
      return latest
    }
    const hasValue = readSettingWriteValue(op, key) !== undefined
    if (!hasValue) {
      return latest
    }
    return !latest || op.createdAt >= latest.createdAt ? op : latest
  }, undefined)

  return latestPreferenceOp && latestPreferenceOp.payload && latestPreferenceOp.payload[key] !== undefined
    ? latestPreferenceOp.payload[key] as T
    : serverValue
}

/**
 * Reconciles a server settings snapshot with setting writes that were queued
 * after that request began. This prevents a late startup response from
 * restoring stale preferences in React state or the local cache.
 */
export function projectFinancialSetting(
  serverSetting: FinancialSetting,
  ops: ReadonlyArray<QueuedOp>,
): FinancialSetting {
  return [...ops]
    .filter(op => op.entity === 'settings' && op.type === 'update' && op.payload)
    .sort((left, right) => left.createdAt - right.createdAt)
    .reduce<FinancialSetting>((setting, op) => ({ ...setting, ...settingWrites(op.targetId, op.payload) }), { ...serverSetting })
}
