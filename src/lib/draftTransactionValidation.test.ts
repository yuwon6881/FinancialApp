import { describe, expect, it } from 'vitest'
import type { LedgerAccount, Transaction, TransactionCategory } from '../types'
import { getDraftTransactionIssues } from './draftTransactionValidation'

const categories: TransactionCategory[] = [{ id: 'food', name: 'Food', type: 'outflow' }]
const draft: Transaction = {
  id: 'draft-1',
  date: '2026-08-13',
  description: 'Lunch',
  category: 'Food',
  ledgerCategory: 'Essentials',
  amount: -12,
  accountId: null,
}

describe('getDraftTransactionIssues', () => {
  it('requires account placement for every bucket transaction', () => {
    expect(getDraftTransactionIssues(draft, categories)).toContain(
      'Choose the account that holds this bucket money.',
    )
    expect(getDraftTransactionIssues({ ...draft, accountId: 'acct-essentials' }, categories)).not.toContain(
      'Choose the account that holds this bucket money.',
    )
  })

  it('accepts a reviewed IncomeSplit draft and validates it like plain Income', () => {
    const incomeCategories: TransactionCategory[] = [{ id: 'salary', name: 'Salary', type: 'inflow' }]
    const incomeDraft: Transaction = {
      ...draft,
      amount: 3400,
      category: 'Salary',
      ledgerCategory: 'IncomeSplit:50,20,20,10',
      accountId: null,
      splitAccountIds: {
        Essentials: 'acct-essentials',
        Growth: 'acct-growth',
        Stability: 'acct-stability',
        Rewards: 'acct-rewards',
      },
    }

    expect(getDraftTransactionIssues(incomeDraft, incomeCategories)).not.toContain(
      'Choose a valid ledger category.',
    )
    expect(getDraftTransactionIssues(incomeDraft, incomeCategories)).not.toContain(
      'Choose the Essentials receiving account.',
    )
    const { Essentials: _unused, ...missingEssentials } = incomeDraft.splitAccountIds!
    void _unused
    expect(getDraftTransactionIssues({
      ...incomeDraft,
      splitAccountIds: missingEssentials,
    }, incomeCategories)).toContain('Choose the Essentials receiving account.')
  })

  describe('against the accounts as they are now', () => {
    const categories = [{ id: 'food', name: 'Food', type: 'outflow' }, { id: 'salary', name: 'Salary', type: 'inflow' }] as TransactionCategory[]
    const account = (id: string, bucket: string, extra: object = {}) => ({ id, name: id, bucket, isArchived: false, ...extra }) as LedgerAccount
    const accounts = [
      account('Maybank', 'Essentials'), account('Old card', 'Essentials', { isArchived: true }),
      account('Fund', 'Stability'), account('Broker', 'Growth'), account('Fun', 'Rewards'),
    ]
    const draft = (extra: Partial<Transaction>): Transaction => ({
      id: 'd', description: 'Lunch', amount: -12, date: '2026-12-30', category: 'Food', ledgerCategory: 'Essentials', ...extra,
    })
    const issues = (extra: Partial<Transaction>) => getDraftTransactionIssues(draft(extra), categories, accounts)

    it('accepts an open account in the right bucket', () => {
      expect(issues({ accountId: 'Maybank' })).toEqual([])
      expect(issues({ ledgerCategory: 'Transfer:Rewards->Growth', amount: 5, accountId: 'Fun', counterAccountId: 'Broker' })).toEqual([])
    })

    it('asks for another when the one chosen was closed, removed or moved', () => {
      expect(issues({ accountId: 'Old card' })).toEqual(['Old card is closed. Choose an open account.'])
      expect(issues({ accountId: 'gone' })).toEqual(['The account chosen for this is no longer there. Choose another.'])
      expect(issues({ accountId: 'Fun' })).toEqual(['Fun is now in Rewards. Choose an Essentials account.'])
      expect(issues({ ledgerCategory: 'Transfer:Rewards->Growth', amount: 5, accountId: 'Fun', counterAccountId: 'Maybank' }))
        .toEqual(['Maybank is now in Essentials. Choose a Growth account.'])
    })

    it('checks both ends of a move and all four parts of a salary', () => {
      expect(issues({ ledgerCategory: 'AccountMove', amount: 5, accountId: 'Maybank', counterAccountId: 'Fun' }))
        .toEqual(['These two accounts are no longer in the same bucket. Choose them again.'])
      expect(issues({
        ledgerCategory: 'IncomeSplit:50,20,20,10', amount: 5, category: 'Salary',
        splitAccountIds: { Essentials: 'Old card', Growth: 'Broker', Stability: 'Fund', Rewards: 'Fun' },
      })).toEqual(['Old card is closed. Choose an open account.'])
    })

    it('says nothing about accounts that have not loaded', () => {
      expect(getDraftTransactionIssues(draft({ accountId: 'Maybank' }), categories, [])).toEqual([])
    })
  })
})
