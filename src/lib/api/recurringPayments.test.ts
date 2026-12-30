import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RecurringPayment } from '../../types'
import { obfuscateAmount } from './amounts'
import { addRecurringPayment, deleteRecurringPayment, updateRecurringPayment } from './recurringPayments'

const bill: RecurringPayment = {
  id: 'rec-1', name: 'Car loan', amount: -500, frequency: 'Monthly', category: 'Transport', ledgerCategory: 'Essentials',
  accountId: 'main', nextDueDate: '2027-01-05', dueDate: 5, startDate: '2026-01-05', active: true, paymentMode: 'Manual',
  // What the server works out for itself, as plain numbers it would refuse to read back.
  recentBills: { '2026-12-05': 500 }, nextScheduledAmount: 498.2, nextPaidAmount: 100, nextAccountId: 'old',
}

function answerWith(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body),
  })
  vi.stubGlobal('fetch', fetchMock)
  return () => JSON.parse(String(fetchMock.mock.calls[0][1].body)) as Record<string, unknown>
}

const wire = { ...bill, amount: obfuscateAmount(-500), recentBills: null, nextScheduledAmount: null, nextPaidAmount: null }

describe('bill requests', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('sends an edit with the bill it was made on, and none of the figures the server works out', async () => {
    const sent = answerWith(wire)
    await updateRecurringPayment('rec-1', { ...bill, name: 'Car' }, bill)

    const { seen, ...edit } = sent() as { seen: Record<string, unknown> }
    for (const body of [edit, seen] as Record<string, unknown>[]) {
      expect(body).toMatchObject({ id: 'rec-1', accountId: 'main', amountMode: 'Fixed', amount: obfuscateAmount(-500) })
      expect(Object.keys(body).filter(key => ['recentBills', 'nextScheduledAmount', 'nextPaidAmount', 'nextAccountId'].includes(key))).toEqual([])
    }
    expect([(edit as Record<string, unknown>).name, seen.name]).toEqual(['Car', 'Car loan'])
  })

  it('brings the reminder of a bill put back by Undo', async () => {
    const sent = answerWith(wire)
    await addRecurringPayment({ ...bill, reminderEnabled: true, reminderMode: 'Daily', reminderLeadDays: 7 })
    expect(sent()).toMatchObject({ reminderEnabled: true, reminderMode: 'Daily', reminderLeadDays: 7 })
  })

  it('answers a delete with the bill the server held', async () => {
    answerWith(wire)
    expect(await deleteRecurringPayment('rec-1', '2026-12-28')).toMatchObject({ id: 'rec-1', amount: -500 })
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toMatch(/\/recurring-payments\/rec-1\?madeOn=2026-12-28$/)
  })
})
