import { describe, expect, it } from 'vitest'
import { getInitialState, transactionFormReducer, type TransactionFormAction } from './transactionFormReducer'

// New/drafted salaries never inherit consent. Editing a persisted reimbursement is different: its
// intent must remain explicit and stable through ordinary edits.

const accepted = () => ({
  ...getInitialState('2026-07-09', 'Other'),
  stabilityTopUpAccepted: true,
  stabilityTopUpAmount: '250.00',
})

const openingActions: [string, TransactionFormAction][] = [
  ['OPEN_CREATE', { type: 'OPEN_CREATE', payload: { defaultCategory: 'Other', todayDate: '2026-07-09' } }],
  ['RESET', { type: 'RESET', todayDate: '2026-07-09', defaultCategory: 'Other' }],
  ['APPLY_RECEIPT', { type: 'APPLY_RECEIPT', payload: { amount: '42.00' }, todayDate: '2026-07-09' }],
  ['APPLY_AI_DRAFT', { type: 'APPLY_AI_DRAFT', payload: { fields: { amount: 1000 } }, todayDate: '2026-07-09' }],
]

describe('transactionFormReducer stabilityTopUpAccepted', () => {
  it('starts unticked', () => {
    expect(getInitialState('2026-07-09', 'Other').stabilityTopUpAccepted).toBe(false)
  })

  it('starts an emergency-fund answer unanswered', () => {
    expect(getInitialState('2026-07-09', 'Other').stabilityReloadIntent).toBe('Unanswered')
  })

  it.each(openingActions)('is cleared by %s, amount included', (_label, action) => {
    const next = transactionFormReducer(accepted(), action)
    expect(next.stabilityTopUpAccepted).toBe(false)
    // An amount left over from a previous entry would silently move money on the next one.
    expect(next.stabilityTopUpAmount).toBe('')
  })

  it('starts with an empty amount so the offer supplies the default', () => {
    expect(getInitialState('2026-07-09', 'Other').stabilityTopUpAmount).toBe('')
  })

  it('loads a persisted reimbursement checked when editing', () => {
    const next = transactionFormReducer(accepted(), {
      type: 'OPEN_EDIT',
      payload: {
        id: 'tx-1', description: 'Salary', amount: '1000', date: '2026-07-09',
        category: 'Other', ledgerCategory: 'Income', txType: 'inflow',
        stabilityRecoveryTopUpAmount: 250,
      },
    })

    expect(next.stabilityTopUpAccepted).toBe(true)
    expect(next.stabilityTopUpAmount).toBe('250.00')
    expect(next.originalDate).toBe('2026-07-09')
  })

  it.each(['OPEN_EDIT', 'OPEN_DRAFT'] as const)('normalizes an encoded income row for %s', type => {
    const next = transactionFormReducer(getInitialState('2026-07-09', 'Other'), {
      type,
      payload: {
        id: 'salary-1', description: 'Salary', amount: '1000', date: '2026-07-09',
        category: 'Other', ledgerCategory: 'IncomeSplit:50,25,15,10', txType: 'inflow',
        stabilityRecoveryTopUpAmount: 250,
      },
    })

    expect(next.ledgerCategory).toBe('Income')
    expect(next.stabilityTopUpAccepted).toBe(true)
    expect(next.stabilityTopUpAmount).toBe('250.00')
  })

  it('loads the persisted emergency-fund answer when editing', () => {
    const next = transactionFormReducer(getInitialState('2026-07-09', 'Other'), {
      type: 'OPEN_EDIT',
      payload: {
        id: 'tx-2', description: 'Emergency fund spend', amount: '250', date: '2026-07-09',
        category: 'Other', ledgerCategory: 'Stability', txType: 'outflow',
        stabilityReloadIntent: 'NotRequired',
      },
    })

    expect(next.stabilityReloadIntent).toBe('NotRequired')
  })

  it('keeps a saved transfer intact if a receipt prefill reaches its editor', () => {
    const transfer = transactionFormReducer(getInitialState('2026-07-09', 'Other'), {
      type: 'OPEN_EDIT',
      payload: {
        id: 'transfer', description: 'Move savings', amount: '125.00', date: '2026-07-09',
        category: 'Other', ledgerCategory: 'Transfer', txType: 'transfer',
      },
    })

    expect(transactionFormReducer(transfer, {
      type: 'APPLY_RECEIPT',
      payload: { amount: 30, description: 'Lunch', ledgerCategory: 'Essentials' },
      todayDate: '2026-07-09',
    })).toBe(transfer)
  })

  it('keeps the account, the put-back and the answers when Ask AI only corrects the wording or amount', () => {
    const salary = {
      ...transactionFormReducer(getInitialState('2026-07-09', ''), {
        type: 'OPEN_EDIT',
        payload: {
          id: 'spend', description: 'Clinic', amount: '125.00', date: '2026-07-09', category: 'Health',
          ledgerCategory: 'Stability', txType: 'outflow', accountId: 'fund-2', stabilityReloadIntent: 'Required',
          stabilityRepaymentCycles: 4, stabilityRecoveryTopUpAmount: 50, postsNextStatement: true,
        },
      }),
    }
    const apply = (fields: Record<string, unknown>) => transactionFormReducer(salary, {
      type: 'APPLY_AI_DRAFT', payload: { fields }, todayDate: '2026-07-20',
    })

    expect(apply({ description: 'Dentist', amount: 130, date: '2026-02-30' })).toMatchObject({
      description: 'Dentist', amount: '130.00', date: '2026-07-09', accountId: 'fund-2',
      stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 4, stabilityTopUpAccepted: true, postsNextStatement: true,
    })
    expect(apply({ ledgerCategory: 'Essentials' })).toMatchObject({
      ledgerCategory: 'Essentials', accountId: null, stabilityReloadIntent: 'Unanswered', stabilityTopUpAccepted: false,
    })
  })

  it('opens a local draft without treating it as a persisted edit', () => {
    const next = transactionFormReducer(getInitialState('2026-07-09', 'Other'), {
      type: 'OPEN_DRAFT',
      payload: {
        id: 'draft-1', description: 'Emergency fund spend', amount: '250', date: '2026-07-09',
        category: 'Other', ledgerCategory: 'Stability', txType: 'outflow',
        stabilityReloadIntent: 'Required',
      },
    })

    expect(next).toMatchObject({
      mode: 'draft',
      editingId: 'draft-1',
      stabilityReloadIntent: 'Required',
      showAddForm: true,
    })
  })

  it('does not carry the answer through a new entry or an unrelated edit', () => {
    const answered = transactionFormReducer(getInitialState('2026-07-09', 'Other'), {
      type: 'SET_FIELD', field: 'stabilityReloadIntent', value: 'Required',
    })
    expect(transactionFormReducer(answered, openingActions[0][1]).stabilityReloadIntent).toBe('Unanswered')
    expect(transactionFormReducer(answered, {
      type: 'SET_FIELD', field: 'amount', value: '1200',
    }).stabilityReloadIntent).toBe('Required')
  })

  it('is set only by an explicit field change', () => {
    const state = transactionFormReducer(
      getInitialState('2026-07-09', 'Other'),
      { type: 'SET_FIELD', field: 'stabilityTopUpAccepted', value: true }
    )
    expect(state.stabilityTopUpAccepted).toBe(true)
  })

  it('survives unrelated edits within the same open form', () => {
    const state = transactionFormReducer(accepted(), { type: 'SET_FIELD', field: 'amount', value: '1200' })
    expect(state.stabilityTopUpAccepted).toBe(true)
  })

  it('normalizes a numeric OCR amount to the form string contract', () => {
    const state = transactionFormReducer(
      getInitialState('2026-07-09', 'Other'),
      {
        type: 'APPLY_RECEIPT',
        payload: { amount: 42.5 },
        todayDate: '2026-07-09',
      },
    )

    expect(state.amount).toBe('42.50')
  })

  it('updates per-bucket split account on SET_SPLIT_ACCOUNT', () => {
    const state = transactionFormReducer(
      getInitialState('2026-07-09', 'Other'),
      {
        type: 'SET_SPLIT_ACCOUNT',
        bucket: 'Growth',
        accountId: 'acc-growth-2',
      },
    )

    expect(state.splitAccountIds.Growth).toBe('acc-growth-2')
  })

  it('starts a new transaction without implicit account placements', () => {
    const state = transactionFormReducer(
      getInitialState('2026-07-09', 'Other'),
      {
        type: 'OPEN_CREATE',
        payload: {
          defaultCategory: 'Other',
          todayDate: '2026-07-09',
        },
      },
    )

    expect(state.splitAccountIds).toEqual({
      Essentials: '',
      Growth: '',
      Stability: '',
      Rewards: '',
    })
    expect(state.accountId).toBe('')
  })

  it('swaps transfer source and target along with their selected accounts', () => {
    const initial = {
      ...getInitialState('2026-07-09', 'Other'),
      transactionType: 'transfer' as const,
      transferSource: 'Essentials' as const,
      transferTarget: 'Rewards' as const,
      accountId: 'acc-ess-1',
      counterAccountId: 'acc-rew-1',
      errors: { accountId: 'Invalid', transferTarget: 'Error' },
    }

    const state = transactionFormReducer(initial, { type: 'SWAP_TRANSFER' })

    expect(state.transferSource).toBe('Rewards')
    expect(state.transferTarget).toBe('Essentials')
    expect(state.accountId).toBe('acc-rew-1')
    expect(state.counterAccountId).toBe('acc-ess-1')
    expect(state.errors.accountId).toBe('')
    expect(state.errors.transferTarget).toBe('')
  })

  it('preserves capture context, amount, date and description across CHANGE_TYPE without preselecting transfer buckets', () => {
    const initial = {
      ...getInitialState('2026-07-09', 'Other'),
      showAddForm: true,
      mode: 'create' as const,
      captureId: 'cap-1',
      captureSource: 'Example bank',
      captureNotices: ['Date inferred'],
      captureExcerpt: 'Payment 48.00',
      description: 'Transfer to buddy',
      amount: '48.00',
      date: '2026-07-08',
      category: 'Food',
      ledgerCategory: 'Essentials' as const,
      accountId: 'acc-ess-1',
      postsNextStatement: true,
    }

    const switched = transactionFormReducer(initial, { type: 'CHANGE_TYPE', transactionType: 'transfer' })

    expect(switched.showAddForm).toBe(true)
    expect(switched.mode).toBe('create')
    expect(switched.captureId).toBe('cap-1')
    expect(switched.captureSource).toBe('Example bank')
    expect(switched.captureNotices).toEqual(['Date inferred'])
    expect(switched.captureExcerpt).toBe('Payment 48.00')
    expect(switched.description).toBe('Transfer to buddy')
    expect(switched.amount).toBe('48.00')
    expect(switched.date).toBe('2026-07-08')
    expect(switched.transactionType).toBe('transfer')
    expect(switched.transferSource).toBe('')
    expect(switched.transferTarget).toBe('')
    expect(switched.ledgerCategory).toBe('')
    expect(switched.category).toBe('')
    expect(switched.accountId).toBeNull()
    expect(switched.counterAccountId).toBeNull()
    expect(switched.postsNextStatement).toBe(false)

    // Re-clicking the active type leaves everything untouched.
    expect(transactionFormReducer(switched, { type: 'CHANGE_TYPE', transactionType: 'transfer' })).toBe(switched)
  })

  it('preserves user fields across CHANGE_TYPE in normal create mode and clears generated transfer descriptions when requested', () => {
    const initial = {
      ...getInitialState('2026-07-09', 'Other'),
      showAddForm: true,
      mode: 'create' as const,
      transactionType: 'transfer' as const,
      description: 'Transfer from Essentials to Rewards',
      amount: '125.00',
      date: '2026-07-07',
    }

    const next = transactionFormReducer(initial, {
      type: 'CHANGE_TYPE',
      transactionType: 'outflow',
      clearGeneratedDescription: true,
    })

    expect(next.transactionType).toBe('outflow')
    expect(next.amount).toBe('125.00')
    expect(next.date).toBe('2026-07-07')
    expect(next.description).toBe('')
    expect(next.transferSource).toBe('Essentials')
    expect(next.transferTarget).toBe('Rewards')
  })
})
