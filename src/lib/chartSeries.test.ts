import { describe, expect, it } from 'vitest'
import { bandPolygon, datedChartX, seriesPaths, seriesBounds, xAt, yAt } from './chartSeries'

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
