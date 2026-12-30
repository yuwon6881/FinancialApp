import { describe, expect, it } from 'vitest'
import { getTransactionCyclePlacement, isTransactionOutsideCycle, outsideCycleNotice } from './transactionCyclePlacement'

describe('transaction cycle placement', () => {
  it('uses the shared clamped cycle boundary rules', () => {
    expect(getTransactionCyclePlacement('2026-02-27', 28)).toEqual({
      month: 'Jan',
      year: 2026,
      label: 'Jan 28th ~ Feb 27th, 2026',
    })
    expect(getTransactionCyclePlacement('2026-02-28', 28)).toEqual({
      month: 'Feb',
      year: 2026,
      label: 'Feb 28th ~ Mar 27th, 2026',
    })
  })

  it('names both years when the cycle runs into the next one', () => {
    expect(getTransactionCyclePlacement('2026-12-31', 28)?.label).toBe('Dec 28th, 2026 ~ Jan 27th, 2027')
    expect(getTransactionCyclePlacement('2027-01-27', 28)).toMatchObject({ month: 'Dec', year: 2026 })
    expect(getTransactionCyclePlacement('2026-12-31', 1)?.label).toBe('Dec 1st ~ Dec 31st, 2026')
  })

  it('compares the transaction cycle with the selected cycle', () => {
    expect(isTransactionOutsideCycle('2026-08-20', 'Mar', 2026, 1)).toBe(true)
    expect(isTransactionOutsideCycle('2026-08-20', 'Aug', 2026, 1)).toBe(false)
  })

  it('says where recorded transactions went, and points at one cycle only when they share it', () => {
    const notice = (...dates: string[]) => outsideCycleNotice(dates, 'Dec', 2026, 28)

    expect(notice('2026-12-29')).toBeNull()
    expect(notice()).toBeNull()
    expect(notice('2026-12-20')).toEqual({
      message: "This transaction's posting date belongs to Nov 28th ~ Dec 27th, 2026.",
      target: { month: 'Nov', year: 2026 },
    })
    expect(notice('2026-12-20', '2026-12-29')?.message)
      .toBe('One of these transactions belongs to Nov 28th ~ Dec 27th, 2026.')
    expect(notice('2026-12-20', '2026-12-29', '2026-12-01')).toEqual({
      message: '2 of these transactions belong to Nov 28th ~ Dec 27th, 2026.',
      target: { month: 'Nov', year: 2026 },
    })
    expect(notice('2026-12-20', '2026-11-20')).toEqual({
      message: '2 of these transactions belong to other cycles.',
      target: null,
    })
  })
})
