import type { PayEarlyResult, RecurringPayment, RecurringReminderSettings, RecurringSettlementResult, StabilityReloadAnswer } from '../../types'
import type { WirePayEarlyResult, WireRecurringPayment, WireRecurringSettlementResult } from '../apiTypes'
import { deobfuscateActiveRecurringPayment, deobfuscateRecurringPayment, deobfuscateTransaction, obfuscateAmount } from './amounts'
import { cachedGet, invalidateCache, jsonBody, request, requestVoid } from './client'

export function fetchRecurringPayments(signal?: AbortSignal): Promise<RecurringPayment[]> {
  return cachedGet('recurringPayments', async () => {
    const data = await request<WireRecurringPayment[] | null>('/recurring-payments', {
      errorMessage: 'Failed to fetch recurring payments',
    })
    return (data || []).map(deobfuscateRecurringPayment)
  }, { signal, staleTime: 300_000 })
}

/** Only what the server reads of a bill. What it works out itself, such as recent bills, stays here. */
function toMutationBody(payment: Partial<RecurringPayment>) {
  return {
    id: payment.id,
    name: payment.name ?? '',
    amountMode: payment.amountMode ?? 'Fixed',
    amount: obfuscateAmount(payment.amount ?? 0),
    frequency: payment.frequency ?? 'Monthly',
    category: payment.category ?? '',
    ledgerCategory: payment.ledgerCategory ?? '',
    accountId: payment.accountId ?? '',
    nextDueDate: payment.nextDueDate,
    dueDate: payment.dueDate,
    startDate: payment.startDate ?? '',
    endDate: payment.endDate,
    active: payment.active,
    paymentMode: payment.paymentMode,
  }
}

/**
 * `madeOn` here and below is the day the change was made on this device. One that had to wait for a
 * connection still counts from then, so a bill that came due in between is neither skipped nor kept
 * on its old terms.
 */
export async function addRecurringPayment(
  payment: Omit<RecurringPayment, 'id'> & { id?: string },
  madeOn?: string,
): Promise<RecurringPayment> {
  const data = await request<WireRecurringPayment>('/recurring-payments', {
    method: 'POST',
    // A bill brought back by an Undo brings its reminder along; a new one has none yet.
    ...jsonBody({
      ...toMutationBody(payment),
      reminderEnabled: payment.reminderEnabled,
      reminderMode: payment.reminderMode,
      reminderLeadDays: payment.reminderLeadDays,
      madeOn,
    }),
    errorMessage: 'Failed to add recurring payment',
  })
  invalidateCache()
  return deobfuscateRecurringPayment(data)
}

export async function toggleRecurringPayment(id: string, active?: boolean, madeOn?: string): Promise<RecurringPayment> {
  const data = await request<WireRecurringPayment>(`/recurring-payments/${id}/toggle`, {
    method: 'PUT',
    // Send the absolute desired state so a coalesced/retried toggle from the offline outbox
    // is idempotent (the server sets the value rather than flipping it). Omitted only for
    // any legacy caller with no known target state (server falls back to a relative flip).
    ...(typeof active === 'boolean' ? jsonBody({ active, madeOn }) : {}),
    errorMessage: 'Failed to toggle recurring payment',
  })
  invalidateCache()
  return deobfuscateRecurringPayment(data)
}

/**
 * `seen` is the bill as it was when this edit was made. With it the server keeps what another
 * device changed in the meantime and this edit left alone.
 */
export async function updateRecurringPayment(
  id: string,
  payment: RecurringPayment,
  seen?: RecurringPayment,
  madeOn?: string,
): Promise<RecurringPayment> {
  const data = await request<WireRecurringPayment>(`/recurring-payments/${id}`, {
    method: 'PUT',
    ...jsonBody({ ...toMutationBody({ ...payment, id }), ...(seen ? { seen: toMutationBody(seen) } : {}), madeOn }),
    errorMessage: 'Failed to update recurring payment',
  })
  invalidateCache()
  return deobfuscateRecurringPayment(data)
}

/** Answers with the bill as the server held it, or nothing when it was already gone. */
export async function deleteRecurringPayment(id: string, madeOn?: string): Promise<RecurringPayment | undefined> {
  const deleted = await request<WireRecurringPayment | undefined>(`/recurring-payments/${id}${madeOn ? `?madeOn=${madeOn}` : ''}`, {
    method: 'DELETE',
    errorMessage: 'Failed to delete recurring payment',
  })
  invalidateCache()
  return deleted ? deobfuscateRecurringPayment(deleted) : undefined
}

export async function updateRecurringPaymentReminder(id: string, settings: RecurringReminderSettings): Promise<void> {
  await requestVoid(`/recurring-payments/${id}/reminder`, {
    method: 'PUT',
    ...jsonBody(settings),
    errorMessage: 'Failed to update the payment reminder',
  })
  invalidateCache()
}

export async function payRecurringPaymentEarly(id: string, occurrenceDate: string, accountId?: string, clientKey?: string): Promise<PayEarlyResult> {
  const data = await request<WirePayEarlyResult>(`/recurring-payments/${id}/pay-early`, {
    method: 'POST',
    ...jsonBody({ occurrenceDate, accountId, ...(clientKey ? { clientKey } : {}) }),
    errorMessage: 'Failed to pay this subscription early',
  })
  invalidateCache()
  return {
    transaction: deobfuscateTransaction(data.transaction),
    settledOccurrenceDate: data.settledOccurrenceDate,
    nextOccurrenceDate: data.nextOccurrenceDate,
  }
}

export async function settleRecurringOccurrence(
  id: string,
  occurrenceDate: string,
  status: 'Paid' | 'Discarded',
  paidDate?: string,
  accountId?: string,
  clientKey?: string,
  transactionId?: string,
  postedAt?: string,
  amount?: number,
  confirmVariable?: boolean,
  reload?: StabilityReloadAnswer,
): Promise<RecurringSettlementResult> {
  const data = await request<WireRecurringSettlementResult>(
    `/recurring-payments/${id}/occurrences/${occurrenceDate}/settle`,
    {
      method: 'POST',
      ...jsonBody({
        status,
        confirmVariable,
        paidDate,
        accountId,
        clientKey,
        transactionId,
        postedAt,
        amount: amount != null ? obfuscateAmount(amount) : undefined,
        ...reload,
      }),
      errorMessage: status === 'Paid' ? 'Failed to confirm this bill' : 'Failed to discard this bill',
    },
  )
  invalidateCache()
  return {
    occurrence: deobfuscateActiveRecurringPayment(data.occurrence),
    transaction: data.transaction ? deobfuscateTransaction(data.transaction) : null,
    nextOccurrenceDate: data.nextOccurrenceDate,
  }
}
