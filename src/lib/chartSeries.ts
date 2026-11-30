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
