import { describe, expect, it } from 'vitest'
import type { LedgerAccount, TransactionCategory } from '../types'
import {
  cardAvailableCredit,
  cardOwed,
  cardPaymentSources,
  cardStatementDue,
  defaultCardPaymentSource,
  defaultRebateCategory,
  isKindAllowedInBucket,
  planCardSettlement,
  splitBucketCards,
} from './creditCards'
import { chargeCountsSinceStatement, nearStatementClose, previousStatementDate } from './cardStatementDates'

describe('statement close dates', () => {
  const card = { kind: 'CreditCard' as const, statementDay: 20 }

  it('finds the close before a close, clamping short months as the server does', () => {
    expect(previousStatementDate(20, '2026-11-20')).toBe('2026-10-20')
    expect(previousStatementDate(31, '2026-03-31')).toBe('2026-02-28')
    expect(previousStatementDate(31, '2026-02-28')).toBe('2026-01-31')
    expect(previousStatementDate(20, '2026-01-20')).toBe('2025-12-20')
  })

  it('offers the next-statement switch only in the last days up to a close', () => {
    expect(nearStatementClose(card, '2026-11-19')).toBe('2026-11-20')
    expect(nearStatementClose(card, '2026-11-20')).toBe('2026-11-20')
    expect(nearStatementClose(card, '2026-11-16')).toBe('2026-11-20')
    expect(nearStatementClose(card, '2026-11-15')).toBeNull()
    expect(nearStatementClose(card, '2026-11-21')).toBeNull()
    expect(nearStatementClose({ kind: 'CreditCard', statementDay: 2 }, '2026-11-29')).toBe('2026-12-02')
    expect(nearStatementClose({ kind: 'Bank', statementDay: 20 }, '2026-11-19')).toBeNull()
    expect(nearStatementClose({ kind: 'CreditCard' }, '2026-11-19')).toBeNull()
  })

  it('counts a charge since the close when dated after it, or marked as posted after it', () => {
    const closed = { statementDay: 20, statementDate: '2026-11-20' }
    expect(chargeCountsSinceStatement(closed, { date: '2026-11-21' })).toBe(true)
    expect(chargeCountsSinceStatement(closed, { date: '2026-11-19' })).toBe(false)
    expect(chargeCountsSinceStatement(closed, { date: '2026-11-19', postsNextStatement: true })).toBe(true)
    expect(chargeCountsSinceStatement(closed, { date: '2026-10-20', postsNextStatement: true })).toBe(false)
  })
})

const account = (overrides: Partial<LedgerAccount>): LedgerAccount => ({
  id: 'acct',
  name: 'Account',
  bucket: 'Essentials',
  kind: 'Bank',
  isArchived: false,
  remaining: 0,
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: '2026-08-01T00:00:00Z',
  ...overrides,
})

describe('credit cards', () => {
  it('keeps cards out of the reserve and savings buckets', () => {
    expect(isKindAllowedInBucket('CreditCard', 'Essentials')).toBe(true)
    expect(isKindAllowedInBucket('CreditCard', 'Rewards')).toBe(true)
    expect(isKindAllowedInBucket('CreditCard', 'Stability')).toBe(false)
    expect(isKindAllowedInBucket('CreditCard', 'Growth')).toBe(false)
    expect(isKindAllowedInBucket('Bank', 'Stability')).toBe(true)
  })

  it('reads a negative card balance as money owed and a card in credit as owing nothing', () => {
    expect(cardOwed(account({ kind: 'CreditCard', remaining: -300 }))).toBe(300)
    expect(cardOwed(account({ kind: 'CreditCard', remaining: 25 }))).toBe(0)
    expect(cardOwed(account({ kind: 'Bank', remaining: -300 }))).toBe(0)
  })

  it('reports available credit only when a limit is recorded', () => {
    expect(cardAvailableCredit(account({ kind: 'CreditCard', remaining: -300, creditLimit: 5000 }))).toBe(4700)
    expect(cardAvailableCredit(account({ kind: 'CreditCard', remaining: -300 }))).toBeNull()
    expect(cardAvailableCredit(account({ kind: 'CreditCard', remaining: -300, creditLimit: null }))).toBeNull()
  })

  it('leaves charges since the close for the next statement and counts payments against this one', () => {
    const card = (overrides: Partial<LedgerAccount>) => account({
      kind: 'CreditCard', remaining: -450, statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 80, ...overrides,
    })
    expect(cardStatementDue(card({}))).toBe(370)
    // Paid more than the statement since the close: nothing is due, never a negative amount.
    expect(cardStatementDue(card({ remaining: -50 }))).toBe(0)
    expect(cardStatementDue(card({ remaining: 20 }))).toBe(0)
  })

  it('does not guess a statement balance the server has not worked out', () => {
    const card = { kind: 'CreditCard' as const, remaining: -450 }
    expect(cardStatementDue(account(card))).toBeNull()
    expect(cardStatementDue(account({ ...card, statementDay: 15, statementDate: null, chargedSinceStatement: null }))).toBeNull()
    expect(cardStatementDue(account({ ...card, statementDay: null, statementDate: '2026-11-15', chargedSinceStatement: 0 }))).toBeNull()
    expect(cardStatementDue(account({ remaining: 100, statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 0 }))).toBeNull()
  })

  it('splits a bucket into cash and card debt, flagging when the cash cannot cover it', () => {
    const bank = account({ id: 'bank', remaining: 200 })
    const visa = account({ id: 'visa', kind: 'CreditCard', remaining: -300 })

    expect(splitBucketCards([bank])).toBeNull()
    expect(splitBucketCards([bank, visa])).toEqual({ cash: 200, owed: 300, isShort: true })
    expect(splitBucketCards([account({ id: 'bank', remaining: 2000 }), visa]))
      .toEqual({ cash: 2000, owed: 300, isShort: false })
  })

  it('ignores a closed card when deciding whether a bucket holds debt', () => {
    expect(splitBucketCards([
      account({ id: 'bank', remaining: 50 }),
      account({ id: 'old-visa', kind: 'CreditCard', isArchived: true }),
    ])).toBeNull()
  })

  it("offers open cash accounts from every bucket, the card's own first and spending before reserves", () => {
    const visa = account({ id: 'visa', kind: 'CreditCard', remaining: -300 })
    const accounts = [
      visa,
      account({ id: 'rewards', bucket: 'Rewards', remaining: 9000 }),
      account({ id: 'cash', kind: 'Cash', remaining: 40 }),
      account({ id: 'bank', remaining: 900 }),
      account({ id: 'closed', remaining: 5000, isArchived: true }),
      account({ id: 'reserve', bucket: 'Stability', remaining: 7000 }),
      account({ id: 'growth', bucket: 'Growth', remaining: 7000 }),
      account({ id: 'other-card', kind: 'CreditCard', remaining: 0 }),
    ]

    expect(cardPaymentSources(visa, accounts).map(source => source.id))
      .toEqual(['bank', 'cash', 'rewards', 'reserve', 'growth'])
  })

  it("suggests the fullest account in the card's own bucket that can cover the payment, and no other bucket's", () => {
    const visa = account({ id: 'visa', kind: 'CreditCard', remaining: -300 })
    const accounts = [visa, account({ id: 'cash', remaining: 310 }), account({ id: 'bank', remaining: 900 }), account({ id: 'rewards', bucket: 'Rewards', remaining: 9000 })]
    expect(defaultCardPaymentSource(visa, accounts, 300)).toBe('bank')
    expect(defaultCardPaymentSource(visa, accounts, 900.01)).toBe('')
    expect(defaultCardPaymentSource(visa, accounts, 0)).toBe('')
  })

  it('prefers a cashback-style inflow category for a rebate, then Other', () => {
    const category = (name: string, type?: TransactionCategory['type'], extra: Partial<TransactionCategory> = {}): TransactionCategory =>
      ({ id: name, name, type, ...extra })

    expect(defaultRebateCategory([category('Food'), category('Other'), category('Card cashback', 'inflow')])).toBe('Card cashback')
    expect(defaultRebateCategory([category('Rebates', 'outflow'), category('Other')])).toBe('Other')
    expect(defaultRebateCategory([category('Refund', 'both', { isPendingDelete: true }), category('Salary', 'inflow')])).toBe('')
    expect(defaultRebateCategory([category('Transfer'), category('Food', 'outflow')])).toBe('')
  })
})

describe('planCardSettlement', () => {
  const visa = account({ id: 'visa', name: 'Visa', kind: 'CreditCard', remaining: -280 })
  const bank = account({ id: 'bank', name: 'Main bank', remaining: 2000 })
  const rewardsBank = account({ id: 'rewards-bank', name: 'Fun money', bucket: 'Rewards', remaining: 500 })
  const base = {
    card: visa,
    source: bank,
    amountPaid: 280,
    remainder: null,
    rebateCategory: 'Cashback',
    date: '2026-10-08',
  }

  it('pays the full amount owed as an in-bucket move that is not spending', () => {
    expect(planCardSettlement(base)).toEqual({
      ok: true,
      rebate: 0,
      stillOwed: 0,
      credit: 0,
      transactions: [{
        date: '2026-10-08',
        description: 'Pay Visa',
        category: 'Transfer',
        ledgerCategory: 'AccountMove',
        amount: 280,
        accountId: 'bank',
        counterAccountId: 'visa',
      }],
    })
  })

  it('clears the card when the bank took the rest off as a rebate', () => {
    const plan = planCardSettlement({ ...base, amountPaid: 250, remainder: 'rebate' })

    expect(plan).toMatchObject({ ok: true, rebate: 30, stillOwed: 0 })
    expect(plan.ok && plan.transactions).toEqual([
      expect.objectContaining({ ledgerCategory: 'AccountMove', amount: 250 }),
      {
        date: '2026-10-08',
        description: 'Rebate on Visa',
        category: 'Cashback',
        ledgerCategory: 'Essentials',
        amount: 30,
        accountId: 'visa',
      },
    ])
  })

  it('leaves the rest owed on a partial payment and records no rebate', () => {
    const plan = planCardSettlement({ ...base, amountPaid: 100, remainder: 'owed' })

    expect(plan).toMatchObject({ ok: true, rebate: 0, stillOwed: 180 })
    expect(plan.ok && plan.transactions).toHaveLength(1)
  })

  it('pays from the other spending bucket as a cross-bucket transfer into the card', () => {
    const plan = planCardSettlement({ ...base, source: rewardsBank, amountPaid: 200, remainder: 'owed' })

    expect(plan.ok && plan.transactions[0]).toMatchObject({
      ledgerCategory: 'Transfer:Rewards->Essentials',
      category: 'Transfer',
      amount: 200,
      accountId: 'rewards-bank',
      counterAccountId: 'visa',
    })
  })

  it('asks what happened to the rest instead of guessing', () => {
    expect(planCardSettlement({ ...base, amountPaid: 250 })).toMatchObject({ ok: false, field: 'remainder' })
  })

  // Banks take more than the bill, whether rounded up or paid twice, and hold it as credit.
  it('keeps what is paid beyond the bill as credit on the card, with nothing left to explain', () => {
    const plan = planCardSettlement({ ...base, amountPaid: 300 })
    expect(plan).toMatchObject({ ok: true, rebate: 0, stillOwed: 0, credit: 20 })
    expect(plan.ok && plan.transactions).toEqual([expect.objectContaining({ amount: 300, counterAccountId: 'visa' })])
  })

  it('records the day the money left, and refuses one that has not come yet', () => {
    const plan = planCardSettlement({ ...base, amountPaid: 250, remainder: 'rebate', date: '2026-10-05', today: '2026-10-08' })
    expect(plan.ok && plan.transactions.map(row => row.date)).toEqual(['2026-10-05', '2026-10-05'])
    expect(planCardSettlement({ ...base, date: '2026-10-09', today: '2026-10-08' })).toMatchObject({ ok: false, field: 'date' })
    expect(planCardSettlement({ ...base, date: '' })).toMatchObject({ ok: false, field: 'date' })
  })

  it('refuses an amount above what the account holds, or not above zero', () => {
    expect(planCardSettlement({ ...base, amountPaid: 0, remainder: 'rebate' })).toMatchObject({ ok: false, field: 'amount' })
    expect(planCardSettlement({ ...base, amountPaid: Number.NaN })).toMatchObject({ ok: false, field: 'amount' })
    expect(planCardSettlement({ ...base, source: { ...rewardsBank, remaining: 200 }, amountPaid: 280 }))
      .toMatchObject({ ok: false, field: 'amount' })
  })

  it('needs a source account, a category for a rebate, and a card that owes something', () => {
    expect(planCardSettlement({ ...base, source: undefined })).toMatchObject({ ok: false, field: 'source' })
    expect(planCardSettlement({ ...base, amountPaid: 250, remainder: 'rebate', rebateCategory: '' }))
      .toMatchObject({ ok: false, field: 'category' })
    expect(planCardSettlement({ ...base, card: { ...visa, remaining: 10 } })).toMatchObject({ ok: false, field: 'amount' })
  })

  it('rejects a payment that rounds to zero and accounts that became ineligible', () => {
    expect(planCardSettlement({ ...base, amountPaid: 0.001, remainder: 'owed' }))
      .toMatchObject({ ok: false, field: 'amount' })
    expect(planCardSettlement({ ...base, card: { ...visa, isArchived: true } }))
      .toMatchObject({ ok: false, field: 'amount' })
    for (const source of [visa, { ...rewardsBank, isArchived: true }]) {
      expect(planCardSettlement({ ...base, source })).toMatchObject({ ok: false, field: 'source' })
    }
  })

  it('pays from Growth as a plain cross-bucket transfer', () => {
    const growth = account({ id: 'growth', bucket: 'Growth', remaining: 900 })
    const plan = planCardSettlement({ ...base, source: growth })

    expect(plan.ok && plan.transactions[0]).toMatchObject({ ledgerCategory: 'Transfer:Growth->Essentials', accountId: 'growth' })
    expect(plan.ok && plan.transactions[0]).not.toHaveProperty('stabilityReloadIntent')
  })

  // A card paid out of Stability is a Stability drawdown, so it needs the same put-back answer.
  it('asks whether a payment out of Stability will be put back and carries the answer', () => {
    const reserve = account({ id: 'reserve', bucket: 'Stability', remaining: 5000 })

    expect(planCardSettlement({ ...base, source: reserve })).toMatchObject({ ok: false, field: 'reload' })
    expect(planCardSettlement({ ...base, source: reserve, stabilityReloadIntent: 'Unanswered' }))
      .toMatchObject({ ok: false, field: 'reload' })

    const putBack = planCardSettlement({ ...base, source: reserve, stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 6 })
    expect(putBack.ok && putBack.transactions[0]).toMatchObject({
      ledgerCategory: 'Transfer:Stability->Essentials',
      stabilityReloadIntent: 'Required',
      stabilityRepaymentCycles: 6,
    })

    const spent = planCardSettlement({ ...base, source: reserve, stabilityReloadIntent: 'NotRequired', stabilityRepaymentCycles: 6 })
    expect(spent.ok && spent.transactions[0]).toMatchObject({ stabilityReloadIntent: 'NotRequired' })
    expect(spent.ok && spent.transactions[0]).not.toHaveProperty('stabilityRepaymentCycles')
  })

  it('ignores a put-back answer on a payment that does not come out of Stability', () => {
    const plan = planCardSettlement({ ...base, stabilityReloadIntent: 'Required' })
    expect(plan.ok && plan.transactions[0]).not.toHaveProperty('stabilityReloadIntent')
  })
})
