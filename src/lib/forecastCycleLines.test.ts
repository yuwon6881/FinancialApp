import { describe, expect, it } from 'vitest'
import type { ForecastBucket, ForecastCycle, ForecastLine } from '../types'
import { cycleShortfalls, forecastCycleLines } from './forecastCycleLines'

const buckets = (Essentials: number, Rewards = 0) => ({ Essentials, Growth: 0, Stability: 0, Rewards })
const cycle = (over: Partial<ForecastCycle> = {}): ForecastCycle => ({
  start: '2026-11-28', end: '2026-12-27', label: 'Dec 2026', isCurrent: false,
  opening: buckets(0), moneyIn: buckets(0), moneyOut: buckets(0), closing: buckets(0),
  lines: [], shortBuckets: [], stabilityTargetReached: false, ...over,
})

describe('forecastCycleLines', () => {
  it('joins one income split into a single line and keeps same-name moves apart', () => {
    const split = (bucket: ForecastBucket, amount: number): ForecastLine =>
      ({ date: '2026-11-28', label: 'Income', bucket, amount, kind: 'Scenario', sourceId: null, incomeGroup: 'income-1' })
    const move = (bucket: ForecastBucket, amount: number): ForecastLine =>
      ({ date: '2026-11-28', label: 'Move', bucket, amount, kind: 'Scenario', sourceId: null, incomeGroup: null })
    const lines = [split('Essentials', 2400.1), split('Growth', 1200.2), move('Rewards', -100), move('Essentials', 100)]
    const result = forecastCycleLines(cycle({ lines }), [])
    expect(result.map(line => [line.label, line.bucket, line.amount])).toEqual([
      ['Income', null, 3600.3], ['Move', 'Rewards', -100], ['Move', 'Essentials', 100],
    ])
    expect(lines[0]).toMatchObject({ bucket: 'Essentials', amount: 2400.1 })
  })

  it('keeps a skipped bill in the cycle it falls in, in date order', () => {
    const rent: ForecastLine = { date: '2026-12-10', label: 'Rent', bucket: 'Essentials', amount: -900, kind: 'Bill', sourceId: 'rent' }
    const skipped = (date: string) => ({ date, label: 'Gym', bucket: 'Essentials' as const, amount: -170, sourceId: `gym:${date}` })
    expect(forecastCycleLines(cycle({ lines: [rent] }), [skipped('2026-12-05'), skipped('2027-01-05')]).map(line => line.sourceId))
      .toEqual(['gym:2026-12-05', 'rent'])
  })
})

describe('cycleShortfalls', () => {
  it('separates ending below zero from starting there or dipping under', () => {
    expect(cycleShortfalls(cycle({ closing: buckets(-800, 40), shortBuckets: ['Rewards', 'Essentials'] })))
      .toEqual({ below: ['Essentials'], starts: [], dips: ['Rewards'] })
    expect(cycleShortfalls(cycle({ opening: buckets(-20), closing: buckets(80), shortBuckets: ['Essentials'] })))
      .toEqual({ below: [], starts: ['Essentials'], dips: [] })
  })
})
