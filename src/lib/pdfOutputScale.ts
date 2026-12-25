/**
 * Every page stays drawn, so a long statement at full sharpness asked for more canvas memory than a
 * phone gives a tab. The pages share this many pixels (about 190 MB) and lose sharpness past it.
 */
const TOTAL_PIXEL_BUDGET = 48_000_000
const PAGE_PIXEL_LIMIT = 16_000_000

export function pdfOutputScale(width: number, height: number, pageCount: number, devicePixelRatio: number): number {
  const wanted = Math.min(devicePixelRatio || 1, 2)
  const allowed = Math.min(PAGE_PIXEL_LIMIT, TOTAL_PIXEL_BUDGET / Math.max(1, pageCount))
  return Math.min(wanted, Math.sqrt(allowed / Math.max(1, width * height)))
}
