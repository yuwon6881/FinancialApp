import { describe, expect, it } from 'vitest'
import type { LedgerAccount } from '../../../types'
import { formCardStatementClose } from './cardStatementForm'
import { mapFormToTransaction } from './transactionFormMapping'
import { getInitialState } from './transactionFormReducer'

const card: LedgerAccount = {
  id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', isArchived: false, remaining: -100,
  statementDay: 20, createdAt: '2026-08-01T00:00:00Z', updatedAt: '2026-08-01T00:00:00Z',
}
const bank: LedgerAccount = { ...card, id: 'bank', kind: 'Bank', statementDay: null, remaining: 500 }

const options = (cardNearClose: boolean) => ({ cardNearClose }) as Parameters<typeof mapFormToTransaction>[1]

const purchase = (overrides: Partial<ReturnType<typeof getInitialState>>) => ({
  ...getInitialState('2026-11-19', 'Food'),
  transactionType: 'outflow' as const,
  ledgerCategory: 'Essentials' as const,
  amount: '50',
  accountId: 'visa',
  ...overrides,
})

describe('next-statement switch on the transaction form', () => {
  it('applies only to a card purchase dated just before its close', () => {
    expect(formCardStatementClose(purchase({}), [card, bank])).toBe('2026-11-20')
    expect(formCardStatementClose(purchase({ date: '2026-11-10' }), [card, bank])).toBeNull()
    expect(formCardStatementClose(purchase({ accountId: 'bank' }), [card, bank])).toBeNull()
    expect(formCardStatementClose(purchase({ transactionType: 'inflow' }), [card, bank])).toBeNull()
  })

  // A purchase moved earlier in the period must not keep a mark the switch no longer shows.
  it('sends the mark only while the switch applies', () => {
    const state = purchase({ postsNextStatement: true })
    expect(mapFormToTransaction(state, options(true)).postsNextStatement).toBe(true)
    expect(mapFormToTransaction(state, options(false)).postsNextStatement).toBe(false)
    expect(mapFormToTransaction(purchase({}), options(true)).postsNextStatement).toBe(false)
  })
})
