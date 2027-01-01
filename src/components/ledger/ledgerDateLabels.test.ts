import { describe, expect, it } from 'vitest'
import { ledgerDayHeading, ledgerRowDate } from './ledgerDateLabels'

describe('ledger date labels', () => {
  it('leaves the year out only for the current one', () => {
    expect(ledgerRowDate('2026-08-20', 2026)).toBe('Aug 20')
    expect(ledgerRowDate('2025-08-20T15:00:00Z', 2026)).toBe('Aug 20, 2025')
    expect(ledgerRowDate('not a date', 2026)).toBe('not a date')
  })

  it('names today and yesterday by the day it is handed, across a year end', () => {
    const newYear = new Date(2027, 0, 1, 0, 30)
    expect(ledgerDayHeading('2027-01-01', newYear)).toBe('Today')
    expect(ledgerDayHeading('2026-12-31', newYear)).toBe('Yesterday')
    expect(ledgerDayHeading('2026-12-30', newYear)).toBe('Wed, Dec 30, 2026')
    expect(ledgerDayHeading('2026-12-30', new Date(2026, 11, 31))).toBe('Yesterday')
  })
})
