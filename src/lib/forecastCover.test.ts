import { describe, expect, it } from 'vitest'
import type { ForecastBucketAmounts, ForecastCycle, ForecastLine } from '../types'
import { coverShortfall } from './forecastCover'
import { readForecast } from './forecastOutlook'

const amounts = (Essentials: number, Growth = 0, Stability = 0, Rewards = 0): ForecastBucketAmounts => ({ Essentials, Growth, Stability, Rewards })
const spend = (date: string, bucket: ForecastLine['bucket'], amount: number): ForecastLine =>
  ({ date, label: 'Bill', bucket, amount, kind: 'Bill', sourceId: null })

function cycle(start: string, end: string, opening: ForecastBucketAmounts, closing: ForecastBucketAmounts, overrides: Partial<ForecastCycle> = {}): ForecastCycle {
  return {
    start, end, label: '', isCurrent: false, opening, closing, moneyIn: amounts(0), moneyOut: amounts(0), lines: [], shortBuckets: [],
    stabilityTargetReached: false, ...overrides,
  }
}
const cover = (cycles: ForecastCycle[]) => coverShortfall(cycles, readForecast(cycles)!)

describe('coverShortfall', () => {
  it('moves the lowest point’s shortfall from the category with the most to spare, on the day it starts', () => {
    const cycles = [
      cycle('2026-11-28', '2026-12-27', amounts(1000, 900, 9000, 2000), amounts(-200, 900, 9000, 2000), { lines: [spend('2026-12-05', 'Essentials', -1200)] }),
      cycle('2026-12-28', '2027-01-27', amounts(-200, 900, 9000, 2000), amounts(-700.55, 900, 9000, 2000), { lines: [spend('2027-01-05', 'Essentials', -500.55)] }),
    ]
    expect(cover(cycles)).toEqual({ from: 'Rewards', to: 'Essentials', amount: 700.55, date: '2026-12-05' })
  })

  it('counts what a category still has to pay later, and what its commitments hold', () => {
    const cycles = [
      cycle('2026-11-28', '2026-12-27', amounts(0, 900, 0, 2000), amounts(-300, 900, 0, 2000), {
        lines: [spend('2026-12-05', 'Essentials', -300)], committed: amounts(0, 100, 0, 0),
      }),
      cycle('2026-12-28', '2027-01-27', amounts(-300, 900, 0, 2000), amounts(-300, 900, 0, 150), {
        lines: [spend('2027-01-05', 'Rewards', -1850)], committed: amounts(0, 400, 0, 0),
      }),
    ]
    // Rewards ends with 150 and Growth with 500 it has not promised.
    expect(cover(cycles)).toMatchObject({ from: 'Growth', amount: 300 })
  })

  it('asks the Stability fund only when nothing else covers it all', () => {
    const short = (rewards: number, stability: number) => cover([
      cycle('2026-11-28', '2026-12-27', amounts(-500, 0, stability, rewards), amounts(-500, 0, stability, rewards)),
    ])
    expect(short(600, 9000)).toMatchObject({ from: 'Rewards', amount: 500 })
    expect(short(400, 9000)).toMatchObject({ from: 'Stability', amount: 500 })
    // Nothing covers it, so the move takes what there is without putting its own category below zero.
    expect(short(120, 300)).toMatchObject({ from: 'Rewards', amount: 120 })
    expect(short(0, 0)).toBeNull()
  })

  it('covers commitments a category cannot keep, and nothing when all is well', () => {
    const cycles = [
      cycle('2026-11-28', '2026-12-27', amounts(500, 800), amounts(500, 800)),
      cycle('2026-12-28', '2027-01-27', amounts(500, 800), amounts(500, 800), { committed: amounts(600) }),
      cycle('2027-01-28', '2027-02-27', amounts(500, 800), amounts(500, 800), { committed: amounts(750) }),
    ]
    expect(cover(cycles)).toEqual({ from: 'Growth', to: 'Essentials', amount: 250, date: '2026-12-28' })
    expect(cover([cycles[0]])).toBeNull()
  })
})
