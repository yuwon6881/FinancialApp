import { describe, expect, it } from 'vitest'
import { bandPolygon, datedAxisLabels, datedChartX, formatCompactAxisValue, niceRangeTicks, readoutDate, seriesPaths, seriesBounds, xAt, yAt } from './chartSeries'

describe('datedAxisLabels', () => {
  const labelsFor = (dates: string[]) => datedAxisLabels(dates, datedChartX(dates, 100), 100).map(label => label.text)

  it('names years on a range of several years, and drops a repeated year', () => {
    expect(labelsFor(['2014-12-31', '2015-01-31', '2020-06-30', '2026-12-06'])).toEqual(['2014', '2020', '2026'])
    expect(labelsFor(['2016-01-31', '2016-02-29', '2021-06-30', '2026-12-06'])).toEqual(['2016', '2021', '2026'])
  })

  it('uses month and year across a year boundary, and day and month inside a short one', () => {
    expect(labelsFor(['2025-12-06', '2026-06-06', '2026-12-06'])).toEqual(["Dec '25", "Jun '26", "Dec '26"])
    expect(labelsFor(['2026-11-06', '2026-11-20', '2026-12-06'])).toEqual(['Nov 6', 'Nov 20', 'Dec 6'])
  })

  it('spreads labels across time even when recent days are dense', () => {
    const monthEnds = Array.from({ length: 24 }, (_, index) => new Date(Date.UTC(2016, index + 1, 0)).toISOString().slice(0, 10))
    const recentDays = Array.from({ length: 120 }, (_, index) => new Date(Date.UTC(2026, 7, 1 + index)).toISOString().slice(0, 10))
    const dates = [...monthEnds, ...recentDays]
    const labels = datedAxisLabels(dates, datedChartX(dates, 720), 720)
    // Not three of four labels inside the last few months.
    expect(labels.filter(label => label.at > 0.9).length).toBeLessThanOrEqual(1)
    expect(labels[0].text).toBe('2016')
  })

  it('places each label at its own point and caps the count', () => {
    const dates = Array.from({ length: 50 }, (_, index) => `2026-01-${String((index % 28) + 1).padStart(2, '0')}`).sort()
    const labels = datedAxisLabels(dates, datedChartX(dates, 720), 720)
    expect(labels.length).toBeLessThanOrEqual(4)
    expect(labels[0].at).toBe(0)
    expect(labels[labels.length - 1].at).toBe(1)
    expect(readoutDate('2026-03-12')).toBe('Mar 12, 2026')
  })
})

describe('seriesBounds', () => {
  it('ignores gaps and anchors to zero so gains read against a stable floor', () => {
    expect(seriesBounds([10, undefined, 40])).toEqual({ min: 0, max: 40 })
  })

  it('gives a flat series a band instead of dividing by zero', () => {
    expect(seriesBounds([25, 25], false)).toEqual({ min: 24, max: 26 })
  })

  it('falls back to a unit band when nothing is known', () => {
    expect(seriesBounds([undefined, undefined])).toEqual({ min: 0, max: 1 })
  })

  it('can track a series on its own scale rather than from zero', () => {
    expect(seriesBounds([100, 120], false)).toEqual({ min: 100, max: 120 })
  })
})

describe('seriesPaths', () => {
  const geometry = { width: 100, height: 100, padding: 10, min: 0, max: 100 }

  it('spreads points across the width and inverts the y axis', () => {
    expect(seriesPaths([0, 100], [0, 100], geometry)).toEqual({ stroke: 'M0,90 L100,10', area: 'M0,100 L0,90 L100,10 V100 Z' })
  })

  it('skips gaps rather than drawing them as zero', () => {
    expect(seriesPaths([0, undefined, 100], [0, 50, 100], geometry)).toEqual({ stroke: 'M0,90 h0 M100,10 h0', area: '' })
  })

  it('centres a lone point', () => {
    expect(xAt(0, 1, 100)).toBe(50)
    expect(datedChartX(['2026-01-01', '2026-01-02', '2026-01-11'], 100)).toEqual([0, 10, 100])
  })

  it('keeps a flat line off the edges', () => {
    expect(yAt(50, geometry)).toBe(50)
  })
})

describe('bandPolygon', () => {
  const geometry = { width: 100, height: 100, padding: 10, min: 0, max: 100 }

  it('walks the upper edge forward and the lower edge back so the shape closes', () => {
    expect(bandPolygon([50, 100], [0, 25], geometry)).toBe('0,50 100,10 100,70 0,90')
  })

  it('stops at the shorter edge rather than drawing a half-open shape', () => {
    expect(bandPolygon([50, 100], [0], geometry)).toBe('50,50 50,90')
  })
})

describe('niceRangeTicks', () => {
  it('fits rounded ticks to the series range so mid-range movements stay readable', () => {
    expect(niceRangeTicks([3_900, 4_460, 4_960])).toEqual([3_500, 4_000, 4_500, 5_000])
    expect(niceRangeTicks([35_360, 41_990, 47_220])).toEqual([35_000, 40_000, 45_000, 50_000])
    expect(niceRangeTicks([3_000, 4_000])).toEqual([3_000, 3_500, 4_000])
  })

  it('anchors to zero when the series starts near zero', () => {
    const ticks = niceRangeTicks([200, 47_220])
    expect(ticks[0]).toBe(0)
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(47_220)
  })

  it('handles flat, empty, and zero series safely', () => {
    expect(niceRangeTicks([undefined, undefined])).toEqual([0, 1])
    expect(niceRangeTicks([0, 0])).toEqual([0, 1])
    const flat = niceRangeTicks([4_000, 4_000])
    expect(flat[0]).toBeLessThan(4_000)
    expect(flat.at(-1)).toBeGreaterThan(4_000)
  })

  it('formats compact axis labels with a true minus sign', () => {
    expect(formatCompactAxisValue(0)).toBe('0')
    expect(formatCompactAxisValue(4_500)).toBe('4.5K')
    expect(formatCompactAxisValue(-1_200)).toBe('−1.2K')
  })
})
