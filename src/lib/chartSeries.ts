/**
 * Geometry shared by the investment line charts. Kept here so the portfolio chart
 * and the per-fund chart cannot drift into two slightly different ways of drawing
 * the same shape.
 *
 * A missing price starts a new path when values resume, so the chart leaves a gap.
 */
export interface SeriesGeometry {
  width: number
  height: number
  /** Vertical breathing room so the line never touches the top or bottom edge. */
  padding?: number
  min: number
  max: number
}

export function seriesBounds(values: Array<number | undefined>, includeZero = true) {
  const present = values.filter((value): value is number => value !== undefined)
  if (present.length === 0) return { min: 0, max: 1 }
  const max = Math.max(...present, includeZero ? 0 : -Infinity)
  const min = Math.min(...present, includeZero ? 0 : Infinity)
  // A flat series would divide by zero; give it a band so it draws mid-height.
  return min === max ? { min: min - 1, max: max + 1 } : { min, max }
}

const AXIS_STEPS = [1, 2, 2.5, 5, 10]
const compactAxisFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const roundTick = (value: number) => Math.round(value * 100) / 100

/**
 * Clean y-axis ticks fitted to the series' own range so short-term windows show actual movement
 * rather than squashing the line to the top of a zero-anchored slab. Anchors to zero when the
 * data itself starts near zero (such as an all-time chart from an empty account).
 */
export function niceRangeTicks(values: ReadonlyArray<number | undefined>, target = 4): number[] {
  const present = values.filter((value): value is number => value !== undefined && Number.isFinite(value))
  if (present.length === 0) return [0, 1]
  let rawMin = Math.min(...present)
  let rawMax = Math.max(...present)
  if (rawMin === rawMax) {
    if (rawMin === 0) return [0, 1]
    const pad = Math.max(Math.abs(rawMin) * 0.05, 1)
    rawMin -= pad
    rawMax += pad
  }
  const low = rawMin >= 0 && rawMax > 0 && rawMin <= rawMax * 0.2 ? 0 : rawMin
  const high = rawMax
  const rough = (high - low) / Math.max(1, target - 1)
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = (AXIS_STEPS.find(candidate => candidate * power >= rough - 1e-9) ?? 10) * power
  const startIndex = Math.floor(low / step + 1e-9)
  const endIndex = Math.ceil(high / step - 1e-9)
  const ticks: number[] = []
  for (let index = startIndex; index <= endIndex; index += 1) {
    ticks.push(roundTick(index * step))
  }
  return ticks.length >= 2 ? ticks : [roundTick(low), roundTick(high || 1)]
}

/** Compact y-axis tick label (`4.5K`, `1.2M`, `0`) with a true minus sign for negative values. */
export function formatCompactAxisValue(value: number): string {
  return compactAxisFormat.format(value === 0 ? 0 : value).replace('-', '−')
}

export function xAt(index: number, count: number, width: number) {
  return count <= 1 ? width / 2 : (index / (count - 1)) * width
}

export function yAt(value: number, { height, padding = 10, min, max }: SeriesGeometry) {
  return height - ((value - min) / (max - min || 1)) * (height - padding * 2) - padding
}

/**
 * SVG `points` for a filled confidence band: the upper edge left-to-right, then
 * the lower edge back right-to-left so the shape closes on itself.
 */
export function bandPolygon(upper: number[], lower: number[], geometry: SeriesGeometry) {
  const count = Math.min(upper.length, lower.length)
  const top = upper.slice(0, count).map((value, index) => `${xAt(index, count, geometry.width)},${yAt(value, geometry)}`)
  const bottom = lower.slice(0, count).map((value, index) => `${xAt(index, count, geometry.width)},${yAt(value, geometry)}`).reverse()
  return [...top, ...bottom].join(' ')
}

export function datedChartX(dates: string[], width: number): number[] {
  const times = dates.map(date => Date.parse(date))
  const start = times[0]
  const duration = times[times.length - 1] - start
  return times.map(time => duration > 0 ? (time - start) / duration * width : width / 2)
}

export function seriesPaths(values: Array<number | undefined>, positions: number[], geometry: SeriesGeometry) {
  const strokes: string[] = []
  const areas: string[] = []
  let run: string[] = []
  let startX = 0
  const finishRun = () => {
    if (run.length === 0) return
    const [first, ...rest] = run
    const tail = rest.map(point => `L${point}`).join(' ')
    strokes.push(`M${first} ${tail || 'h0'}`)
    if (tail) areas.push(`M${startX},${geometry.height} L${first} ${tail} V${geometry.height} Z`)
    run = []
  }
  values.forEach((value, index) => {
    if (value === undefined) {
      finishRun()
      return
    }
    const x = positions[index]
    if (run.length === 0) startX = x
    run.push(`${x},${yAt(value, geometry)}`)
  })
  finishRun()
  return { stroke: strokes.join(' '), area: areas.join(' ') }
}

export function nearestDatedChartIndex(svg: SVGSVGElement, clientX: number, positions: number[]) {
  const transform = svg.getScreenCTM()
  if (!transform || transform.a === 0) return 0
  const plotX = (clientX - transform.e) / transform.a
  return positions.reduce((nearest, x, index) =>
    Math.abs(x - plotX) < Math.abs(positions[nearest] - plotX) ? index : nearest, 0)
}

/** SVG view boxes can be letterboxed inside the responsive frame. Use plot coordinates. */
export function nearestChartIndex(svg: SVGSVGElement, clientX: number, count: number, startX: number, endX: number) {
  if (count <= 1) return 0
  const transform = svg.getScreenCTM()
  if (!transform || transform.a === 0 || startX === endX) return 0
  const plotX = (clientX - transform.e) / transform.a
  return Math.max(0, Math.min(count - 1, Math.round((plotX - startX) / (endX - startX) * (count - 1))))
}

export interface DatedAxisLabel {
  /** Index of the point the label sits under. */
  index: number
  /** Position as a fraction of the chart width, 0 to 1. */
  at: number
  text: string
}

const axisDate = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' })

/**
 * A few x-axis labels for a dated series, placed at the points' own positions. The format follows
 * the span so a reader can always tell when a point is: days and months for a short range, month
 * and year once it crosses a year, and the year alone past about three years -- the long ranges
 * where a bare month would be ambiguous.
 */
export function datedAxisLabels(dates: readonly string[], positions: readonly number[], width: number, maxLabels = 4): DatedAxisLabel[] {
  if (dates.length === 0 || width <= 0) return []
  const spanDays = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86_400_000
  const format = spanDays > 3 * 366
    ? (iso: string) => iso.slice(0, 4)
    : spanDays > 300 || dates[0].slice(0, 4) !== dates[dates.length - 1].slice(0, 4)
      ? (iso: string) => axisDate(iso, { month: 'short', year: '2-digit' }).replace(' ', " '")
      : (iso: string) => axisDate(iso, { day: 'numeric', month: 'short' })
  // Labels go at even steps of the width, each on the point nearest that step: a series that mixes
  // month-ends with a dense run of recent days would otherwise crowd every label into the run.
  const count = Math.min(maxLabels, dates.length)
  const nearest = (target: number) => positions.reduce((best, x, index) =>
    Math.abs(x - target) < Math.abs(positions[best] - target) ? index : best, 0)
  const indexes = count <= 1
    ? [0]
    : Array.from(new Set(Array.from({ length: count }, (_, step) => nearest((step * width) / (count - 1))))).sort((a, b) => a - b)
  const labels = indexes.map(index => ({ index, at: (positions[index] ?? 0) / width, text: format(dates[index]) }))
  // Year labels on a long range can repeat (two points in one year); keep only the first.
  return labels.filter((label, position) => position === 0 || label.text !== labels[position - 1].text)
}

/** A readout date: `Mar 12, 2026`, never a bare ISO string. */
export function readoutDate(iso: string): string {
  return axisDate(iso, { day: 'numeric', month: 'short', year: 'numeric' })
}
