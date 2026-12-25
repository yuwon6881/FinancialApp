import { describe, expect, it } from 'vitest'
import { pdfOutputScale } from './pdfOutputScale'

describe('pdfOutputScale', () => {
  it('draws a short document as sharply as the screen shows it', () => {
    expect(pdfOutputScale(600, 850, 3, 2)).toBe(2)
    expect(pdfOutputScale(600, 850, 3, 3)).toBe(2)
  })

  it('keeps every page of a long, zoomed statement within the shared budget', () => {
    const [width, height, pages] = [1800, 2550, 60]
    const scale = pdfOutputScale(width, height, pages, 2)
    expect(width * scale * height * scale * pages).toBeLessThanOrEqual(48_000_001)
    expect(scale).toBeGreaterThan(0)
  })
})
