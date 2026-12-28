import { describe, expect, it } from 'vitest'
import type { LedgerAccount } from '../types'
import { balanceInputValue, bucketFloorError, planBucketUpdate, splitHeldTotal } from './balanceUpdate'

const account = (id: string, remaining: number, extra: Partial<LedgerAccount> = {}): LedgerAccount => ({
  id, name: id, bucket: 'Essentials', kind: 'Bank', isArchived: false, remaining, createdAt: '', updatedAt: '', ...extra,
})
const money = (value: number) => `RM ${value.toFixed(2)}`
const plan = (accounts: LedgerAccount[], inputs: Record<string, string>, hold?: { goals: number; bills: number; committed: number }) =>
  planBucketUpdate({ bucket: 'Essentials', accounts, inputs, hold, money })

describe('planBucketUpdate', () => {
  it('takes what each bank shows today and works out the change to the account and its bucket', () => {
    const result = plan([account('bank', 1000), account('cash', 200)], { bank: '950.50', cash: '200.00' })
    expect(result.lines.map(line => [line.account.id, line.diff, line.changed])).toEqual([['bank', -49.5, true], ['cash', 0, false]])
    expect(result).toMatchObject({ before: 1200, after: 1150.5, diff: -49.5, changedCount: 1, error: undefined })
  })

  it('keeps an account whose field is left blank as it is recorded, never as zero', () => {
    const result = plan([account('bank', 1000)], { bank: '' })
    expect(result.lines[0]).toMatchObject({ target: 1000, changed: false, error: undefined })
    expect(plan([account('bank', 1000)], { bank: '0.00' }).lines[0]).toMatchObject({ target: 0, changed: true })
  })

  it('reads a card as the amount owed and stores it below zero', () => {
    const visa = account('visa', -280, { kind: 'CreditCard' })
    expect(balanceInputValue(visa.remaining, visa.kind)).toBe('280.00')
    expect(plan([visa], { visa: '300.00' }).lines[0]).toMatchObject({ target: -300, diff: -20 })
    expect(balanceInputValue(0, 'CreditCard')).toBe('0.00')
    expect(balanceInputValue(15, 'CreditCard')).toBe('-15.00')
  })

  it('leaves closed accounts out of the editable lines but still counts what they hold', () => {
    const result = plan([account('bank', 100), account('old', 30, { isArchived: true })], { bank: '120.00', old: '0.00' })
    expect(result.lines.map(line => line.account.id)).toEqual(['bank'])
    expect(result).toMatchObject({ before: 130, after: 150 })
  })

  it('refuses a new negative balance but keeps one a settled bill already left below zero', () => {
    const overdrawn = account('bank', -40)
    expect(plan([overdrawn], { bank: '-40.00' }).lines[0]).toMatchObject({ changed: false, error: undefined })
    expect(plan([overdrawn], { bank: '-41.00' }).lines[0].error).toBe('This account cannot go below zero.')
    expect(plan([account('bank', 10)], { bank: '-1.00' }).lines[0].error).toBe('This account cannot go below zero.')
  })

  it('counts an unreadable or half-typed amount as not ready rather than as a change', () => {
    const result = plan([account('bank', 10), account('cash', 5)], { bank: '12+', cash: '9.00' })
    expect(result.lines[0]).toMatchObject({ target: 10, changed: false, isIncomplete: true })
    expect(result.changedCount).toBe(1)
  })

  it('refuses an amount above the most a balance can be', () => {
    expect(plan([account('bank', 10)], { bank: '99999999999999.00' }).lines[0].error).toMatch(/cannot exceed/)
  })

  describe('money held for goals and bills', () => {
    const hold = { goals: 350, bills: 980, committed: 1330 }

    it('splits a total into what is free and how far short it is', () => {
      expect(splitHeldTotal(1600, hold)).toEqual({ free: 270, short: 0 })
      expect(splitHeldTotal(1300, hold)).toEqual({ free: 0, short: 30 })
      expect(plan([account('bank', 1600)], { bank: '1700.00' }, hold).error).toBeUndefined()
    })

    it('stops a change that would spend it, naming the amount short', () => {
      const result = plan([account('bank', 1600)], { bank: '1300.00' }, hold)
      expect(result.error).toMatch(/RM 1330\.00/)
      expect(result.error).toMatch(/RM 30\.00/)
    })

    it('lets a bucket that is already short be raised or rearranged', () => {
      const accounts = [account('bank', 1000), account('cash', 100)]
      expect(plan(accounts, { bank: '1050.00' }, hold)).toMatchObject({ after: 1150, error: undefined })
      expect(plan(accounts, { bank: '900.00', cash: '200.00' }, hold).error).toBeUndefined()
      expect(plan(accounts, { bank: '999.00' }, hold).error).toBeTruthy()
    })
  })
})

describe('bucketFloorError', () => {
  it('is silent when nothing is held or it is not known yet', () => {
    expect(bucketFloorError({ bucket: 'Growth', before: 100, after: 0, hold: undefined, money })).toBeUndefined()
    expect(bucketFloorError({ bucket: 'Growth', before: 100, after: 0, hold: { goals: 0, bills: 0, committed: 0 }, money })).toBeUndefined()
  })
})
