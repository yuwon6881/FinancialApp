import { describe, expect, it } from 'vitest'
import type { CashFlowForecast, ForecastBucket, ForecastCycle, ForecastLine } from '../types'
import { balanceNote, buildForecastOutlook, everydaySpendingPace, isWaitingForPay, niceTicks, readForecast } from './forecastOutlook'

const buckets = (Essentials: number, Growth = 0, Stability = 0, Rewards = 0) => ({ Essentials, Growth, Stability, Rewards })
const line = (date: string, amount: number, bucket: ForecastBucket = 'Essentials', label = 'Line'): ForecastLine =>
  ({ date, label, bucket, amount, kind: 'Bill', sourceId: null })
const cycle = (over: Partial<ForecastCycle> = {}): ForecastCycle => ({
  start: '2026-11-24', end: '2026-11-27', label: 'Rest of this cycle', isCurrent: true,
  opening: buckets(1000), moneyIn: buckets(0), moneyOut: buckets(0), closing: buckets(1000),
  lines: [], shortBuckets: [], stabilityTargetReached: false, ...over,
})

describe('buildForecastOutlook', () => {
  it('draws a dip that recovers before the cycle ends, netting each day', () => {
    const outlook = buildForecastOutlook([cycle({
      end: '2026-12-27', closing: buckets(900),
      lines: [line('2026-12-10', 1200, 'Essentials', 'Refund'), line('2026-12-01', -1300, 'Essentials', 'Rent'), line('2026-12-10', 0.5, 'Essentials', 'Interest'), line('2026-12-10', -0.5, 'Essentials', 'Interest')],
    })], 'Essentials')!
    expect(outlook.points.map(point => [point.date, point.balance])).toEqual([
      ['2026-11-24', 1000], ['2026-12-01', -300], ['2026-12-10', 900], ['2026-12-27', 900],
    ])
    expect(outlook.points[2].changes).toEqual(['Refund', 'Interest'])
    expect(outlook.lowest).toMatchObject({ date: '2026-12-01', balance: -300 })
    expect(outlook).toMatchObject({ opening: 1000, closing: 900, change: -100 })
  })

  it('folds overdue bills into today and ignores other buckets unless reading the total', () => {
    const cycles = [cycle({
      opening: buckets(1000, 500), closing: buckets(800, 450),
      lines: [line('2026-11-24', -200), line('2026-11-25', -50, 'Growth')],
    })]
    expect(buildForecastOutlook(cycles, 'Essentials')!.points.map(point => point.balance)).toEqual([800, 800])
    expect(buildForecastOutlook(cycles, 'Total')!.points.map(point => point.balance)).toEqual([1300, 1250, 1250])
  })
})

describe('readForecast', () => {
  it('names the first bucket to run out by date, and its lowest point', () => {
    expect(readForecast([cycle({
      opening: buckets(100, 100), closing: buckets(-50, 0), lines: [line('2026-11-27', -150), line('2026-11-25', -200, 'Growth'), line('2026-11-26', 100, 'Growth')],
    })])).toEqual({ kind: 'below-zero', bucket: 'Growth', date: '2026-11-25', alreadyThere: false, lowest: { date: '2026-11-25', balance: -100 } })
  })

  it('says a bucket already below zero is there now', () => {
    expect(readForecast([cycle({ opening: buckets(-5), closing: buckets(-5) })]))
      .toMatchObject({ kind: 'below-zero', bucket: 'Essentials', alreadyThere: true })
  })

  it('warns when a cycle closes on less than its commitments hold, and otherwise says how far it is clear', () => {
    const later = cycle({ start: '2026-11-28', end: '2026-12-27', isCurrent: false })
    expect(readForecast([cycle(), { ...later, committed: buckets(1040.5, 20) }]))
      .toEqual({ kind: 'commitments-short', bucket: 'Essentials', by: '2026-12-27', gap: 40.5 })
    expect(readForecast([cycle(), later])).toEqual({ kind: 'clear', until: '2026-12-27' })
    expect(readForecast([])).toBeNull()
  })
})

describe('balanceNote', () => {
  const forecast = (cycles: ForecastCycle[], over: Partial<CashFlowForecast['forecast']> = {}, stabilityTarget = 10_000): CashFlowForecast => ({
    today: '2026-11-24', stabilityTarget, skippedBills: [],
    forecast: { cycles, incomeKnown: true, everydaySpendingIncluded: true, stabilityTargetReachedOn: null, ...over },
  })

  it('dates a shortfall by its first day, matching the headline, unless it is already there today', () => {
    const dipsTwice = cycle({
      opening: buckets(100), closing: buckets(-20),
      lines: [line('2026-11-25', -150), line('2026-11-26', 100), line('2026-11-27', -70)],
    })
    expect(balanceNote(forecast([dipsTwice]), 'Essentials')).toEqual({ kind: 'below-zero', on: '2026-11-25' })
    expect(balanceNote(forecast([cycle({ opening: buckets(-5), closing: buckets(-5) })]), 'Essentials')).toEqual({ kind: 'below-zero', on: null })
  })

  it('still mentions a dip that recovers', () => {
    const dip = cycle({ opening: buckets(100), closing: buckets(50), lines: [line('2026-11-25', -150), line('2026-11-26', 100)] })
    expect(balanceNote(forecast([dip]), 'Essentials')).toEqual({ kind: 'dips', on: '2026-11-25' })
    const recovering = cycle({ opening: buckets(-40), closing: buckets(60), lines: [line('2026-11-26', 100)] })
    expect(balanceNote(forecast([recovering]), 'Essentials')).toEqual({ kind: 'recovers', on: '2026-11-26' })
  })

  it('reads commitments per bucket and never nets them into the total', () => {
    const held = cycle({ opening: buckets(1000, 500), closing: buckets(1000, 500), committed: buckets(1040.5, 120) })
    expect(balanceNote(forecast([held]), 'Essentials')).toEqual({ kind: 'short', amount: 40.5 })
    expect(balanceNote(forecast([held]), 'Growth')).toEqual({ kind: 'free', amount: 380 })
    expect(balanceNote(forecast([held]), 'Total')).toEqual({ kind: 'change', amount: 0 })
  })

  it('gives Stability its target, then what is still to be put back', () => {
    const at = (balance: number, owed?: number) => cycle({ opening: buckets(0, 0, balance), closing: buckets(0, 0, balance), stabilityOwed: owed })
    expect(balanceNote(forecast([at(10_000)]), 'Stability')).toEqual({ kind: 'target', on: null })
    expect(balanceNote(forecast([at(4000, 300)], { stabilityTargetReachedOn: '2027-01-05' }), 'Stability')).toEqual({ kind: 'target', on: '2027-01-05' })
    expect(balanceNote(forecast([at(4000)], { stabilityPutBackOn: '2026-12-28' }), 'Stability')).toEqual({ kind: 'put-back', on: '2026-12-28' })
    expect(balanceNote(forecast([at(4000, 300)]), 'Stability')).toEqual({ kind: 'owed', amount: 300 })
    expect(balanceNote(forecast([at(4000)], {}, 0), 'Stability')).toEqual({ kind: 'change', amount: 0 })
  })
})

describe('isWaitingForPay', () => {
  const forecast = (incomeThisCycle: number | undefined): CashFlowForecast => ({
    today: '2026-11-24', stabilityTarget: 0, skippedBills: [], incomeThisCycle,
    forecast: { cycles: [cycle()], incomeKnown: true, everydaySpendingIncluded: false, stabilityTargetReachedOn: null },
  })
  it('only speaks up when the server says none was recorded', () => {
    expect(isWaitingForPay(forecast(0), false)).toBe(true)
    expect(isWaitingForPay(forecast(0), true)).toBe(false)
    expect(isWaitingForPay(forecast(5500), false)).toBe(false)
    expect(isWaitingForPay(forecast(undefined), false)).toBe(false)
  })
})

describe('everydaySpendingPace', () => {
  it('scales what was spent to a whole cycle once a week has passed', () => {
    const now = new Date()
    const at = (day: number) => new Date(now.getFullYear(), now.getMonth(), day)
    const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    expect(everydaySpendingPace({ nonRecurringEssentialsSpent: 300 }, 1, at(10))).toBe(30 * days)
    expect(everydaySpendingPace({ nonRecurringEssentialsSpent: 300 }, 1, at(3))).toBeNull()
    expect(everydaySpendingPace({ nonRecurringEssentialsSpent: 0 }, 1, at(10))).toBeNull()
    expect(everydaySpendingPace(undefined, 1, at(10))).toBeNull()
  })
})

describe('niceTicks', () => {
  it('covers the range with round values and always includes zero', () => {
    expect(niceTicks(0, 12_480)).toEqual([0, 5000, 10000, 15000])
    expect(niceTicks(-320, 900)).toEqual([-500, 0, 500, 1000])
    expect(niceTicks(700, 1000)).toEqual([0, 500, 1000])
    expect(niceTicks(-80, -20)).toEqual([-100, -50, 0])
    expect(niceTicks(0, 0)).toEqual([0, 1])
  })
})
