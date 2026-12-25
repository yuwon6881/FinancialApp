import { describe, expect, it } from 'vitest'
import type { LedgerAccount, RecurringPayment } from '../types'
import { buildAccountBillRosters } from './accountBillRoster'
import { accountRowStatus } from './accountRowStatus'

const today = new Date(2026, 7, 20)
const account = (partial: Partial<LedgerAccount>): LedgerAccount => ({
  id: 'a', name: 'Everyday', bucket: 'Essentials', kind: 'Bank', remaining: 100,
  isArchived: false, createdAt: '', updatedAt: '', ...partial,
})
const bill = (id: string, nextDueDate: string, active = true): RecurringPayment => ({
  id, name: id, amount: 50, frequency: 'Monthly', category: 'Utilities', ledgerCategory: 'Essentials',
  accountId: 'a', nextDueDate, dueDate: 1, startDate: '2026-01-01', active, paymentMode: 'Manual',
})
const roster = (...bills: RecurringPayment[]) => buildAccountBillRosters(bills, today).get('a')
const status = (partial: Partial<LedgerAccount>, options: { roster?: ReturnType<typeof roster>; hideSensitive?: boolean } = {}) =>
  accountRowStatus(account(partial), { hideSensitive: false, today, ...options })

describe('accountRowStatus', () => {
  it('says nothing when nothing is pressing', () => {
    expect(status({})).toBeNull()
    expect(status({ kind: 'CreditCard', remaining: -280, creditLimit: 4000 })).toBeNull()
  })

  it('puts what is wrong before what is due', () => {
    const due = roster(bill('net', '2026-08-22'))
    expect(status({ remaining: -20 }, { roster: due })).toEqual({ text: 'overdrawn', tone: 'problem' })
    expect(status({ kind: 'CreditCard', remaining: -5100, creditLimit: 5000 }, { roster: due })).toEqual({ text: 'over its limit', tone: 'problem' })
  })

  it('flags a statement that still has something to pay, and not one that is paid or unknown', () => {
    const card = { kind: 'CreditCard', remaining: -900, statementDay: 15, statementDate: '2026-08-15' } as const
    expect(status({ ...card, chargedSinceStatement: 400 })?.text).toBe('statement due')
    expect(status({ ...card, chargedSinceStatement: 900 })).toBeNull()
    expect(status({ ...card, statementDay: undefined, chargedSinceStatement: 400 })).toBeNull()
  })

  it('names a near bill, counts the rest, and leaves paused ones out', () => {
    expect(status({}, { roster: roster(bill('net', '2026-08-22'), bill('gym', '2026-09-10')) })).toEqual({ text: 'bill due 22 Aug', tone: 'attention' })
    expect(status({}, { roster: roster(bill('net', '2026-09-08'), bill('gym', '2026-09-10')) })?.text).toBe('2 bills')
    expect(status({}, { roster: roster(bill('net', '2026-09-08')) })?.text).toBe('1 bill')
    expect(status({}, { roster: roster(bill('old', '2026-08-22', false)) })).toBeNull()
  })

  it('never lets a hidden balance show through its status', () => {
    expect(status({ remaining: -20 }, { hideSensitive: true })).toBeNull()
    expect(status({ kind: 'CreditCard', remaining: -5100, creditLimit: 5000 }, { hideSensitive: true })).toBeNull()
    expect(status({ kind: 'CreditCard', remaining: -900, statementDay: 15, statementDate: '2026-08-15', chargedSinceStatement: 0 }, { hideSensitive: true })).toBeNull()
  })

  it('says closed and nothing else for a closed account', () => {
    expect(status({ isArchived: true, remaining: -20 })?.text).toBe('closed')
  })
})
