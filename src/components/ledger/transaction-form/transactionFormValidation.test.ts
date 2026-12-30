import { describe, expect, it } from 'vitest'
import { validateTransactionForm } from './transactionFormValidation'
import type { LedgerAccount } from '../../../types'

const validForm = {
  description: 'Move funds',
  amount: '25.00',
  date: '2026-07-13',
  transactionType: 'transfer',
  transferSource: 'Rewards',
  transferTarget: 'Growth',
  accountId: 'acc-rewards-1',
  counterAccountId: 'acc-growth-1',
}

describe('validateTransactionForm', () => {
  it('accepts a transfer between distinct buckets', () => {
    expect(validateTransactionForm(validForm)).toEqual({})
  })

  it('requires explicit source and target categories for a detected transfer draft', () => {
    expect(validateTransactionForm({
      ...validForm,
      transferSource: '',
      transferTarget: '',
      accountId: '',
      counterAccountId: '',
    })).toMatchObject({
      transferSource: 'Choose the source category.',
      transferTarget: 'Choose the target category.',
      accountId: 'Choose the account sending the money.',
      counterAccountId: 'Choose the account receiving the money.',
    })
  })

  it('does not ask for income receiving accounts after changing a draft to a transfer', () => {
    expect(validateTransactionForm({ ...validForm, ledgerCategory: 'Income' })).toEqual({})
  })

  it('asks about Stability repayment only after a transfer has an outgoing route', () => {
    const fromStability = { ...validForm, transferSource: 'Stability', transferTarget: '' }
    expect(validateTransactionForm(fromStability)).not.toHaveProperty('stabilityReloadIntent')
    expect(validateTransactionForm({ ...fromStability, ledgerCategory: 'AccountMove', transferTarget: 'Growth' }))
      .not.toHaveProperty('stabilityReloadIntent')
  })

  it('requires distinct accounts for a same-bucket transfer', () => {
    expect(validateTransactionForm({ ...validForm, transferTarget: 'Rewards', counterAccountId: 'acc-rewards-1' })).toMatchObject({
      counterAccountId: 'Choose two different accounts.',
    })
  })

  it('accepts a transfer in the same bucket when distinct accounts are selected', () => {
    expect(validateTransactionForm({
      ...validForm,
      transferTarget: 'Rewards',
      accountId: 'acc-rewards-1',
      counterAccountId: 'acc-rewards-2',
    })).toEqual({})
  })

  it.each(['Rewards', 'Growth'] as const)('rejects an AccountMove with an unavailable or mismatched %s target', targetBucket => {
    const accounts = [
      { id: 'acc-rewards-1', bucket: 'Rewards', isArchived: false },
      { id: 'acc-other', bucket: targetBucket, isArchived: targetBucket === 'Rewards' },
    ] as LedgerAccount[]
    expect(validateTransactionForm({
      ...validForm,
      ledgerCategory: 'AccountMove',
      transferTarget: 'Rewards',
      counterAccountId: 'acc-other',
      accounts,
    })).toHaveProperty('counterAccountId')
  })

  it('rejects a transfer in the same bucket when the same account is selected for both legs', () => {
    expect(validateTransactionForm({
      ...validForm,
      transferTarget: 'Rewards',
      accountId: 'acc-rewards-1',
      counterAccountId: 'acc-rewards-1',
    })).toMatchObject({
      counterAccountId: 'Choose two different accounts.',
    })
  })

  it('requires an answer when an outflow takes money from Stability', () => {
    expect(validateTransactionForm({
      description: 'Emergency fund spend',
      amount: '25.00',
      date: '2026-07-13',
      transactionType: 'outflow',
      ledgerCategory: 'Stability',
      transferSource: 'Essentials',
      transferTarget: 'Rewards',
      accountId: 'acc-stability-1',
      stabilityReloadIntent: 'Unanswered',
    })).toMatchObject({
      stabilityReloadIntent: 'Choose whether you will put this money back.',
    })
  })

  it('accepts either explicit answer and ignores the field for other categories', () => {
    const base = {
      description: 'Emergency fund spend',
      amount: '25.00',
      date: '2026-07-13',
      transactionType: 'transfer',
      ledgerCategory: 'Essentials',
      transferSource: 'Stability',
      transferTarget: 'Rewards',
      accountId: 'acc-essentials-1',
      counterAccountId: 'acc-rewards-1',
    }
    expect(validateTransactionForm({ ...base, stabilityReloadIntent: 'Required' })).toEqual({})
    expect(validateTransactionForm({ ...base, stabilityReloadIntent: 'NotRequired' })).toEqual({})
    expect(validateTransactionForm({ ...base, transferSource: 'Essentials' })).toEqual({})
  })

  it('refuses a day that is not on the calendar', () => {
    const base = {
      description: 'Lunch', amount: '12.00', transactionType: 'outflow', category: 'Food',
      ledgerCategory: 'Essentials', accountId: 'acc-essentials-1',
    }
    expect(validateTransactionForm({ ...base, date: '2026-02-30' })).toEqual({ date: 'Choose a date that exists.' })
    expect(validateTransactionForm({ ...base, date: '2028-02-29' })).toEqual({})
  })
})
