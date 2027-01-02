import { describe, expect, it } from 'vitest'
import type { TrendPoint } from '../types'
import { TREND_PLOT, cycleOrdinal, trendAxisLabels, trendChanges, trendPath, trendPointLabel, trendPositions, trendSpan, trendZeroLine } from './growthTrendChart'

const point = (cycleKey: string, balance: number): TrendPoint => ({ cycleKey, month: cycleKey.slice(5), balance })

describe('growthTrendChart', () => {
  // A bucket can be overdrawn, so the floor of the plot is not always zero.
  it('keeps zero on the plot and says where it is, above the floor once a balance is negative', () => {
    expect(trendZeroLine([point('2026-01', 0), point('2026-02', 200)])).toBe(TREND_PLOT.bottom)
    const crossing = [point('2026-01', 300), point('2026-02', -100)]
    expect(trendPositions(crossing).map(({ y }) => y)).toEqual([TREND_PLOT.top, TREND_PLOT.bottom])
    expect(trendZeroLine(crossing)).toBe(TREND_PLOT.bottom - 0.25 * (TREND_PLOT.bottom - TREND_PLOT.top))
    const owed = [point('2026-01', -50), point('2026-02', -100)]
    expect(trendZeroLine(owed)).toBe(TREND_PLOT.top)
    expect(trendPositions(owed)[0].y).toBe((TREND_PLOT.top + TREND_PLOT.bottom) / 2)
  })

  it('spaces a thinned all-time series by cycle, not by index', () => {
    const points = [point('2015-12', 100), point('2016-12', 200), point('2017-12', 300), point('2018-06', 350)]
    const xs = trendPositions(points).map(position => position.x)
    expect(xs[0]).toBe(TREND_PLOT.left)
    expect(xs[3]).toBe(TREND_PLOT.right)
    // A year apart, then half a year: the last gap is half the others.
    expect(xs[1] - xs[0]).toBeCloseTo(xs[2] - xs[1])
    expect(xs[3] - xs[2]).toBeCloseTo((xs[2] - xs[1]) / 2)
  })

  describe('the line', () => {
    /** Every height the drawn line reaches between one point and the next. */
    const heights = (path: string) => {
      const numbers = path.split(/[MCL]/).filter(Boolean).map(part => part.trim().split(/[ ,]/).map(Number))
      return numbers.slice(1).map((segment, index) => {
        const from = numbers[index].at(-1)!
        const [, first, , second, , to] = segment
        return Array.from({ length: 101 }, (_, step) => {
          const t = step / 100
          return (1 - t) ** 3 * from + 3 * (1 - t) ** 2 * t * first + 3 * (1 - t) * t ** 2 * second + t ** 3 * to
        })
      })
    }

    it.each([
      ['a fund that starts late', [0, 0, 5000, 5200]],
      ['a fund spent and filled again', [4000, 4100, 200, 150, 3900]],
      ['one that goes below zero and back', [300, -100, -90, 250, 250]],
    ])('never draws a balance that was not there: %s', (_, balances) => {
      const positions = trendPositions(balances.map((balance, index) => point(`2026-0${index + 1}`, balance)))
      heights(trendPath(positions)).forEach((segment, index) => {
        const [low, high] = [positions[index].y, positions[index + 1].y].sort((left, right) => left - right)
        expect(Math.min(...segment)).toBeGreaterThanOrEqual(low - 0.11)
        expect(Math.max(...segment)).toBeLessThanOrEqual(high + 0.11)
      })
    })

    it('is straight between two points and nothing but a start for one', () => {
      const [from, to] = trendPositions([point('2026-01', 0), point('2026-02', 40)])
      expect(trendPath([from, to])).toBe('M 15.0,105.0 L 485.0,15.0')
      expect(trendPath([from])).toBe('M 15.0,105.0')
      expect(trendPath([])).toBe('')
    })
  })

  it('says which cycles a series covers', () => {
    expect(trendSpan([point('2026-03', 1), point('2026-08', 2)])).toBe('Mar 2026 to Aug 2026')
    expect(trendSpan([point('2026-03', 1)])).toBe('Mar 2026')
    expect(trendSpan([])).toBe('')
  })

  it('lists what each point changed by, newest first, with no change claimed for the first', () => {
    const points = [point('2026-01', 100.1), point('2026-02', 100.4), point('2026-03', 80.4)]
    expect(trendChanges(points)).toEqual([
      { point: points[2], change: -20 },
      { point: points[1], change: 0.3 },
      { point: points[0], change: null },
    ])
    expect(trendChanges([])).toEqual([])
  })

  it('scales to the balances themselves instead of padding the top to 1000', () => {
    const [low, high] = trendPositions([point('2026-01', 0), point('2026-02', 40)])
    expect(low.y).toBe(TREND_PLOT.bottom)
    expect(high.y).toBe(TREND_PLOT.top)
  })

  it('keeps a decade of large balances inside the plot and a flat series on a zero baseline', () => {
    const positions = trendPositions([point('2016-12', 5_000_000_000), point('2026-12', 12_500_000_000)])
    for (const { y } of positions) {
      expect(y).toBeGreaterThanOrEqual(TREND_PLOT.top)
      expect(y).toBeLessThanOrEqual(TREND_PLOT.bottom)
    }
    // Zero stays in view as the baseline, so a steady positive balance rides the top edge and an
    // empty one lies on the floor.
    const flat = trendPositions([point('2026-01', 70), point('2026-02', 70)])
    expect(flat.map(position => position.y)).toEqual([TREND_PLOT.top, TREND_PLOT.top])
    const empty = trendPositions([point('2026-01', 0), point('2026-02', 0)])
    expect(empty.map(position => position.y)).toEqual([TREND_PLOT.bottom, TREND_PLOT.bottom])
  })

  it('labels points with their year and reads malformed keys honestly', () => {
    expect(trendPointLabel(point('2026-03', 1))).toBe('Mar 2026')
    expect(trendPointLabel({ cycleKey: '', month: 'Mar', balance: 1 })).toBe('Mar')
    expect(cycleOrdinal('2026-13')).toBeNull()
  })

  it('draws at most six axis labels, using years for a year-end series', () => {
    const points = Array.from({ length: 12 }, (_, index) => point(`${2015 + index}-12`, index)).concat(point('2027-07', 20))
    const labels = trendAxisLabels(points, trendPositions(points))
    expect(labels.length).toBeLessThanOrEqual(6)
    expect(labels[0]).toMatchObject({ index: 0, text: '2015' })
    expect(labels[labels.length - 1]).toMatchObject({ index: 12, text: '2027' })
    // Never two labels closer than an even share of the width.
    for (let position = 1; position < labels.length; position++) {
      expect(labels[position].x - labels[position - 1].x).toBeGreaterThanOrEqual((TREND_PLOT.right - TREND_PLOT.left) / 7)
    }
  })

  it('shows months inside one year and month-and-year across a boundary', () => {
    const inYear = [point('2026-01', 1), point('2026-02', 2), point('2026-03', 3)]
    expect(trendAxisLabels(inYear, trendPositions(inYear)).map(label => label.text)).toEqual(['Jan', 'Feb', 'Mar'])
    const seven = ['01', '02', '03', '04', '05', '06', '07'].map(month => point(`2026-${month}`, 1))
    expect(trendAxisLabels(seven, trendPositions(seven)).map(label => label.text)).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul'])
    const across = [point('2025-11', 1), point('2025-12', 2), point('2026-01', 3)]
    expect(trendAxisLabels(across, trendPositions(across)).map(label => label.text)).toEqual(["Nov '25", "Dec '25", "Jan '26"])
  })
})
