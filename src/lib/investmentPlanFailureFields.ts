import type { QueuedOp } from './outbox'

/**
 * Plain-language fields for a failed investment plan, classification, or order change. Their
 * payloads carry group keys and instrument ids, which mean nothing to a person, so the generic
 * key/value listing must never show them. Returns null for any other entity.
 */
export function investmentPlanFailureFields(op: QueuedOp): Array<{ label: string; value: string }> | null {
  const payload = op.payload
  if (!payload) return null

  if (op.entity === 'investmentPlan') {
    const groups = Array.isArray(payload.groups)
      ? payload.groups.flatMap((group: { label?: unknown; targetPercentage?: unknown }) => typeof group?.label === 'string'
        ? [payload.targetsEnabled && typeof group.targetPercentage === 'number' ? `${group.label} ${group.targetPercentage}%` : group.label]
        : [])
      : []
    const fields = [{ label: 'Groups', value: groups.length > 0 ? groups.join(', ') : 'None' }]
    if (typeof payload.groupingEnabled === 'boolean') fields.push({ label: 'Grouping', value: payload.groupingEnabled ? 'On' : 'Off' })
    if (typeof payload.targetsEnabled === 'boolean') fields.push({ label: 'Targets', value: payload.targetsEnabled ? 'On' : 'Off' })
    return fields
  }

  if (op.entity === 'investmentAllocation') {
    // Older queued changes carry only the key; never show it.
    const group = payload.sleeve == null
      ? 'Not sorted'
      : typeof payload.groupLabel === 'string' ? payload.groupLabel : 'A group'
    return [{ label: 'Group', value: group }]
  }

  if (op.entity === 'investmentAllocationOrder') {
    const count = Array.isArray(payload.instrumentIds) ? payload.instrumentIds.length : 0
    return [{ label: 'Investments in the new order', value: String(count) }]
  }

  return null
}
