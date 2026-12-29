import { describe, expect, it } from 'vitest'
import type { InvestmentActivity } from '../types'
import type { InvestmentActivityScanResult } from './api'
import {
  amountsFromScan,
  findRecordedActivity,
  findRecordedCashFlow,
  formatWorkedOutPrice,
  investmentSuggestion,
  scanNotes,
  scannedAccountId,
  scannedInstrumentId,
} from './investmentScanReview'

const scan = (overrides: Partial<InvestmentActivityScanResult> = {}): InvestmentActivityScanResult => ({
  type: 'Buy', accountId: null, instrumentId: null, tradeDate: '2026-08-20', units: null, unitPrice: null,
  cashAmount: null, fees: null, taxes: null, currency: 'USD', confidence: 0.9, ...overrides,
})

describe('amountsFromScan', () => {
  it('works out whichever trade figure the image leaves out', () => {
    expect(amountsFromScan(scan({ units: 4, unitPrice: 2.5 }), 'Buy')).toMatchObject({ cashAmount: '10.00', workedOut: 'gross' })
    expect(amountsFromScan(scan({ units: 3, cashAmount: 10 }), 'Buy')).toMatchObject({ unitPrice: '3.333333', workedOut: 'price' })
    expect(amountsFromScan(scan({ unitPrice: 4, cashAmount: 10 }), 'Buy')).toMatchObject({ units: '2.5', workedOut: 'units' })
  })

  // The server refuses three figures that do not multiply out, so a price printed to the cent
  // would make a perfectly good contract note impossible to save.
  it('lets the gross settle a price the broker printed rounded', () => {
    expect(amountsFromScan(scan({ units: 15.2731, unitPrice: 65.47, cashAmount: 999.95 }), 'Buy'))
      .toMatchObject({ unitPrice: '65.471319', cashAmount: '999.95', workedOut: 'price' })
    expect(amountsFromScan(scan({ units: 10, unitPrice: 25.5, cashAmount: 255 }), 'Buy'))
      .toMatchObject({ unitPrice: '25.50', workedOut: null })
  })

  it('leaves out what the activity type does not show', () => {
    expect(amountsFromScan(scan({ units: 40, unitPrice: 2, cashAmount: 80, taxes: 24 }), 'Dividend'))
      .toEqual({ units: '', unitPrice: '', cashAmount: '80.00', fees: '0.00', taxes: '24.00', workedOut: null })
    expect(amountsFromScan(scan({ cashAmount: 5, fees: 5 }), 'FeeTax')).toMatchObject({ cashAmount: '5.00', fees: '0.00' })
  })

  it('shows a worked-out price in cents or finer', () => {
    expect(formatWorkedOutPrice(10)).toBe('10.00')
    expect(formatWorkedOutPrice(0.0525)).toBe('0.0525')
  })
})

describe('choosing the records a scan belongs to', () => {
  it('leaves an unmatched investment unchosen rather than taking the first one', () => {
    const saved = [{ id: 'a' }, { id: 'b' }]
    expect(scannedInstrumentId(scan({ instrumentId: 'b' }), saved)).toBe('b')
    expect(scannedInstrumentId(scan(), saved)).toBe('')
    expect(scannedInstrumentId(scan({ instrumentId: 'gone' }), [{ id: 'a' }])).toBe('')
    expect(scannedAccountId(scan(), saved)).toBe('')
    expect(scannedAccountId(scan(), [{ id: 'only' }])).toBe('only')
  })

  it('takes a search term from what the image prints', () => {
    expect(investmentSuggestion(scan({ symbol: 'NYSEARCA: vt', instrumentName: ' Vanguard Total World ' })))
      .toEqual({ symbol: 'VT', name: 'Vanguard Total World', currency: 'USD' })
    expect(investmentSuggestion(scan())).toBeNull()
  })
})

describe('scanNotes', () => {
  const voo = { symbol: 'VOO', currency: 'USD' }
  const ids = (result: InvestmentActivityScanResult, form: Parameters<typeof scanNotes>[1]) => scanNotes(result, form).map(note => note.id)

  it('has nothing to say about a scan that settled everything', () => {
    expect(scanNotes(scan(), { kind: 'activity', accountId: 'a', instrument: voo })).toEqual([])
  })

  it('names what it could not match and offers to add only an investment', () => {
    const notes = scanNotes(scan({ symbol: 'VT', instrumentName: 'Vanguard Total World', accountName: 'IBKR' }), { kind: 'activity', accountId: '' })
    expect(notes.map(note => note.text)).toEqual([
      '“IBKR” does not match one of your accounts. Choose the one this belongs to.',
      '“VT · Vanguard Total World” is not in your investments yet. Add it, or choose the one it belongs to.',
    ])
    expect(notes.map(note => Boolean(note.offersInvestment))).toEqual([false, true])
  })

  it('follows the choices made since: currency is judged against the chosen investment', () => {
    expect(ids(scan({ currency: 'MYR' }), { kind: 'activity', accountId: 'a', instrument: voo })).toEqual(['currency'])
    expect(ids(scan({ currency: 'MYR' }), { kind: 'cash', accountId: 'a' })).toEqual([])
  })

  it('reports an unread type and date, worked-out charges and further activities', () => {
    expect(ids(scan({ type: null, tradeDate: null, activityCount: 3, checks: ['feesWorkedOut', 'severalActivities'] }),
      { kind: 'activity', accountId: 'a', instrument: voo })).toEqual(['type', 'fees', 'date', 'several'])
    expect(ids(scan({ checks: ['taxesWorkedOut', 'dateUnclear', 'figuresDisagree'] }),
      { kind: 'activity', accountId: 'a', instrument: voo })).toEqual(['figures', 'taxes', 'date'])
  })
})

describe('noticing a repeat', () => {
  const recorded: InvestmentActivity = {
    id: '1', accountId: 'a', instrumentId: 'i', type: 'Buy', tradeDate: '2026-08-20T00:00:00', units: 10, cashAmount: 100, fees: 1, taxes: 0, createdAt: '',
  }
  const draft = { accountId: 'a', instrumentId: 'i', type: 'Buy' as const, tradeDate: '2026-08-20', units: 10, cashAmount: 100 }

  it('matches the same trade whatever its fees, and nothing else', () => {
    expect(findRecordedActivity(draft, [recorded])).toBe(recorded)
    expect(findRecordedActivity({ ...draft, units: 9 }, [recorded])).toBeUndefined()
    expect(findRecordedActivity({ ...draft, tradeDate: '2026-08-21' }, [recorded])).toBeUndefined()
    expect(findRecordedActivity(draft, [{ ...recorded, isPendingDelete: true }])).toBeUndefined()
    expect(findRecordedActivity({ ...draft, cashAmount: undefined }, [recorded])).toBeUndefined()
  })

  it('compares a withdrawal by its size, since it is stored as money out', () => {
    const flow = { id: '2', accountId: 'a', type: 'Withdrawal' as const, currency: 'USD', amount: -50, date: '2026-08-20' }
    expect(findRecordedCashFlow({ ...flow, amount: 50 }, [flow])).toBe(flow)
    expect(findRecordedCashFlow({ ...flow, amount: 51 }, [flow])).toBeUndefined()
  })
})

describe('scanNotes on a hard-to-read image', () => {
  it('asks for every figure to be checked when the reader was unsure', () => {
    const notes = scanNotes(scan({ type: 'Dividend', confidence: 0.4, tradeDate: '2026-01-02' }), { kind: 'cash', accountId: 'acc-1' })

    expect(notes.map(note => note.id)).toContain('unclear')
  })

  it('says nothing extra for a clear image', () => {
    const notes = scanNotes(scan({ type: 'Dividend', confidence: 0.9, tradeDate: '2026-01-02' }), { kind: 'cash', accountId: 'acc-1' })

    expect(notes.map(note => note.id)).not.toContain('unclear')
  })
})
