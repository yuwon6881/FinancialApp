import type { TrendPoint } from '../types'
import { MONTH_NAMES } from './cycle'
import { roundMoney } from './money'

/** Plot area inside the bucket trend's 500x120 view box. */
export const TREND_PLOT = { left: 15, right: 485, top: 15, bottom: 105 } as const

/** Months since year 0 for a `yyyy-MM` cycle key; null when the key is missing or malformed. */
export function cycleOrdinal(cycleKey: string | undefined): number | null {
  const match = /^(\d{4})-(\d{2})$/.exec(cycleKey ?? '')
  if (!match) return null
  const month = Number(match[2])
  return month >= 1 && month <= 12 ? Number(match[1]) * 12 + month : null
}

const trendRange = (points: readonly TrendPoint[]) => {
  const balances = points.map(point => point.balance)
  return { min: Math.min(0, ...balances), max: Math.max(0, ...balances) }
}

/** Where zero sits on the plot: its floor, unless a balance goes below it. */
export function trendZeroLine(points: readonly TrendPoint[]): number {
  const { min, max } = trendRange(points)
  return max === min ? TREND_PLOT.bottom : TREND_PLOT.bottom - (-min / (max - min)) * (TREND_PLOT.bottom - TREND_PLOT.top)
}

/**
 * Plot positions for a bucket's trend.
 *
 * x follows the cycle each point belongs to, not its index: the all-time series thins to one point
 * per year past two years and ends on the selected cycle, so an index axis would squeeze the last
 * few months into the same width as a whole year. y spans the points' own range with zero always
 * kept in view, since this is a running balance that may also be overdrawn; it never pads the top
 * to an arbitrary floor that flattened small balances.
 */
export function trendPositions(points: readonly TrendPoint[]): Array<{ x: number; y: number }> {
  if (points.length === 0) return []
  const { min, max } = trendRange(points)
  const span = max - min
  const ordinals = points.map(point => cycleOrdinal(point.cycleKey))
  const dated = ordinals.every((ordinal): ordinal is number => ordinal !== null)
  const first = dated ? ordinals[0] as number : 0
  const last = dated ? ordinals[ordinals.length - 1] as number : points.length - 1
  const width = TREND_PLOT.right - TREND_PLOT.left
  const height = TREND_PLOT.bottom - TREND_PLOT.top
  return points.map((point, index) => {
    const position = dated ? (ordinals[index] as number) - first : index
    const x = last === first ? (TREND_PLOT.left + TREND_PLOT.right) / 2 : TREND_PLOT.left + (position / (last - first)) * width
    const y = span === 0 ? TREND_PLOT.bottom : TREND_PLOT.bottom - ((point.balance - min) / span) * height
    return { x, y }
  })
}

/**
 * A smooth line through the points that never leaves the range between two neighbours (monotone
 * cubic, after Fritsch and Carlson). A plain spline swings past a sharp change, so a fund that went
 * from nothing to 5,000 was drawn dipping below zero first.
 */
export function trendPath(positions: ReadonlyArray<{ x: number; y: number }>): string {
  if (positions.length === 0) return ''
  const at = ({ x, y }: { x: number; y: number }) => `${x.toFixed(1)},${y.toFixed(1)}`
  const steps = positions.slice(1).map((next, index) => {
    const width = next.x - positions[index].x
    return { width, slope: width > 0 ? (next.y - positions[index].y) / width : 0 }
  })
  if (steps.length < 2) return `M ${positions.map(at).join(' L ')}`
  const inner = steps.slice(1).map((after, index) => {
    const before = steps[index]
    // Level where the line turns or runs flat, and otherwise never steeper than either side allows.
    if (before.slope * after.slope <= 0) return 0
    const mean = (before.slope * after.width + after.slope * before.width) / (before.width + after.width)
    return Math.sign(mean) * Math.min(2 * Math.abs(before.slope), 2 * Math.abs(after.slope), Math.abs(mean))
  })
  const first = (3 * steps[0].slope - inner[0]) / 2
  const last = (3 * steps[steps.length - 1].slope - inner[inner.length - 1]) / 2
  const slopes = [first, ...inner, last]
  return steps.reduce((path, { width }, index) => {
    const [from, to] = [positions[index], positions[index + 1]]
    return `${path} C ${at({ x: from.x + width / 3, y: from.y + slopes[index] * width / 3 })} ${at({ x: to.x - width / 3, y: to.y - slopes[index + 1] * width / 3 })} ${at(to)}`
  }, `M ${at(positions[0])}`)
}

/** "Mar 2026" when the key is readable, otherwise the month name the server sent. */
export function trendPointLabel(point: TrendPoint): string {
  const ordinal = cycleOrdinal(point.cycleKey)
  if (ordinal === null) return point.month
  const year = Math.floor((ordinal - 1) / 12)
  return `${MONTH_NAMES[(ordinal - 1) % 12]} ${year}`
}

/** "Jan 2026 to Aug 2026": the cycles a series really covers, whatever range was asked for. */
export function trendSpan(points: readonly TrendPoint[]): string {
  if (points.length === 0) return ''
  const [first, last] = [trendPointLabel(points[0]), trendPointLabel(points[points.length - 1])]
  return first === last ? first : `${first} to ${last}`
}

/** Every point with how much the balance moved since the one before it, newest first. */
export function trendChanges(points: readonly TrendPoint[]): Array<{ point: TrendPoint; change: number | null }> {
  return points
    .map((point, index) => ({ point, change: index === 0 ? null : roundMoney(point.balance - points[index - 1].balance) }))
    .reverse()
}

/**
 * The few x-axis labels that fit: never more than `maxLabels`, always the first and last point.
 * Bare month names are short, so one more of them fits.
 * A series inside one calendar year shows months; one that crosses years shows `Mon 'yy`; a
 * long series of year-ends shows years alone.
 */
export function trendAxisLabels(
  points: readonly TrendPoint[],
  positions: ReadonlyArray<{ x: number }>,
  widestLabels = 6,
): Array<{ index: number; x: number; text: string }> {
  if (points.length === 0) return []
  const ordinals = points.map(point => cycleOrdinal(point.cycleKey))
  const years = new Set(ordinals.map(ordinal => (ordinal === null ? null : Math.floor((ordinal - 1) / 12))))
  const yearEndsOnly = points.length > 2 && ordinals.slice(0, -1).every(ordinal => ordinal !== null && ordinal % 12 === 0)
  const maxLabels = years.size <= 1 ? widestLabels + 1 : widestLabels
  const text = (index: number) => {
    const ordinal = ordinals[index]
    if (ordinal === null) return points[index].month
    const year = Math.floor((ordinal - 1) / 12)
    const month = MONTH_NAMES[(ordinal - 1) % 12]
    // The last point of a year-end series is the selected cycle, part-way through its year; the
    // year alone keeps it as short as its neighbours, and the readout names the month.
    if (yearEndsOnly) return String(year)
    if (years.size <= 1) return month
    return `${month} '${String(year).slice(-2)}`
  }
  const count = Math.min(maxLabels, points.length)
  const indexes = count <= 1
    ? [0]
    : Array.from(new Set(Array.from({ length: count }, (_, step) => Math.round((step * (points.length - 1)) / (count - 1)))))
  const labels = indexes.map(index => ({ index, x: positions[index]?.x ?? 0, text: text(index) }))
  // Points spaced by date can bunch up (a final partial year beside the last year-end), so keep
  // the last label and drop any earlier one that would sit on top of the label after it.
  const minGap = (TREND_PLOT.right - TREND_PLOT.left) / (maxLabels + 1)
  const kept: typeof labels = []
  for (let position = labels.length - 1; position >= 0; position--) {
    const label = labels[position]
    const next = kept[0]
    if (next && (next.x - label.x < minGap || next.text === label.text)) continue
    kept.unshift(label)
  }
  return kept
}
