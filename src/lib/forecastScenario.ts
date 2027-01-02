// The Forecast workspace's scenario is temporary by design: it lives in view state and an
// optional on-device draft, and is only ever sent to the read-only forecast endpoint. These pure
// helpers are the whole editing model, so the view hook stays a thin coordinator.

import type { ForecastBucket, ForecastScenario, ForecastScenarioItem } from '../types'
import { FORECAST_BUCKETS } from '../types'
import { parseSkippedBills } from './forecastSkippedBills'
import { evaluateMathString } from './math'

export const FORECAST_MIN_CYCLES = 1
export const FORECAST_MAX_CYCLES = 12
export const FORECAST_DEFAULT_CYCLES = 4
export const FORECAST_MAX_ITEMS = 50
export const FORECAST_LABEL_MAX = 80
export const FORECAST_CYCLE_OPTIONS = Array.from({ length: FORECAST_MAX_CYCLES - FORECAST_MIN_CYCLES + 1 }, (_, index) => {
  const value = index + FORECAST_MIN_CYCLES
  return { value, label: value === 1 ? '1 cycle ahead' : `${value} cycles ahead` }
})
const FORECAST_MAX_AMOUNT = 100_000_000

const DRAFT_KEY = 'financial-app:forecast-scenario:v2:'
const draftKey = (account: string, currency: string) => DRAFT_KEY + JSON.stringify([account, currency])

const dateFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
})
const dayFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dateAtUtc = (date: string) => new Date(`${date}T00:00:00Z`)

export function formatForecastDate(date: string): string {
  return dateFormat.format(dateAtUtc(date))
}

export function formatForecastRange(start: string, end: string): string {
  return dateFormat.formatRange(dateAtUtc(start), dateAtUtc(end))
}

/** "28 Dec", for places where the year is already on screen. */
export function formatForecastDay(date: string): string {
  return dayFormat.format(dateAtUtc(date))
}

/**
 * "28 Dec – 27 Jan": a cycle by its own days, which is what tells the rows of a list apart. Joined
 * by hand, because `formatRange` adds both years to the one cycle that crosses New Year.
 */
export function formatForecastSpan(start: string, end: string): string {
  return `${formatForecastDay(start)} – ${formatForecastDay(end)}`
}

function isDateOnly(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const parsed = dateAtUtc(date)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date
}

export const emptyScenario = (): ForecastScenario => ({
  cycles: FORECAST_DEFAULT_CYCLES,
  incomePerCycle: null,
  everydaySpendingPerCycle: null,
  items: [],
  skippedBills: [],
  skippedOn: {},
})

/**
 * Every what-if the sheet can describe. A move is two linked lines — out of one bucket and into
 * another on the same day — so the server needs no new concept and the total never changes.
 */
export type ScenarioChangeKind = 'move' | 'spend' | 'add' | 'income'

export interface ScenarioChangeDraft {
  kind: ScenarioChangeKind
  label: string
  date: string
  amount: string
  /** The bucket spent from, added to, or (for a move) taken from. */
  bucket: ForecastBucket
  /** Where a move lands. */
  toBucket: ForecastBucket
  everyCycle: boolean
}

/** What a change is called until the user names it. */
export function defaultChangeLabel({ kind, bucket, toBucket }: Pick<ScenarioChangeDraft, 'kind' | 'bucket' | 'toBucket'>): string {
  switch (kind) {
    case 'move': return `Move ${bucket} to ${toBucket}`
    case 'spend': return `${bucket} spending`
    case 'add': return `Money into ${bucket}`
    case 'income': return 'Extra income'
  }
}

const validateAmountAndDate = (date: string, raw: string): number | string => {
  if (!isDateOnly(date)) return 'Pick a date.'
  const evaluated = parseArithmeticAmount(raw)
  if (evaluated !== null && evaluated > FORECAST_MAX_AMOUNT) return 'Enter an amount of 100,000,000 or less.'
  return parseOptionalAmount(raw) || 'Enter an amount above zero.'
}

/** The lines one change adds, or the reason it cannot be added yet. */
export function buildScenarioChange(draft: ScenarioChangeDraft, newId: () => string): ForecastScenarioItem[] | string {
  const isMove = draft.kind === 'move'
  if (isMove && draft.bucket === draft.toBucket) return 'Choose two different categories.'
  const label = draft.label.trim() || defaultChangeLabel(draft)
  if (label.length > FORECAST_LABEL_MAX) return `Keep the name under ${FORECAST_LABEL_MAX} characters.`
  const amount = validateAmountAndDate(draft.date, draft.amount)
  if (typeof amount === 'string') return amount
  const line = (signed: number, bucket: ForecastBucket | null): ForecastScenarioItem => ({
    id: newId(), label, date: draft.date, amount: signed, bucket, ...(draft.everyCycle && { everyCycle: true }),
  })
  if (draft.kind === 'income') return [line(amount, null)]
  if (!isMove) return [line(draft.kind === 'add' ? amount : -amount, draft.bucket)]
  const transferId = newId()
  return [{ ...line(-amount, draft.bucket), transferId }, { ...line(amount, draft.toBucket), transferId }]
}

/** Every line of the change one line belongs to: both halves of a move, or the line alone. */
function changeLines(items: readonly ForecastScenarioItem[], id: string): ForecastScenarioItem[] {
  const line = items.find(item => item.id === id)
  if (!line) return []
  return line.transferId ? items.filter(item => item.transferId === line.transferId) : [line]
}

/** How many of the items one change takes up. */
export const scenarioChangeSize = (items: readonly ForecastScenarioItem[], id: string) => changeLines(items, id).length

/** One change as the form that made it, so it can be edited. Null when it is no longer there. */
export function draftOfChange(items: readonly ForecastScenarioItem[], id: string): ScenarioChangeDraft | null {
  const lines = changeLines(items, id)
  if (lines.length === 0) return null
  const from = lines.find(line => line.amount < 0)
  const to = lines.find(line => line.amount > 0)
  const [{ label, date, amount, bucket, everyCycle = false }] = lines
  const kind: ScenarioChangeKind = from && to ? 'move' : bucket === null ? 'income' : amount > 0 ? 'add' : 'spend'
  const draft = {
    kind,
    bucket: (from ?? to)?.bucket ?? 'Essentials',
    toBucket: from && to?.bucket ? to.bucket : 'Essentials',
  } satisfies Partial<ScenarioChangeDraft>
  return {
    ...draft,
    // A name the app chose follows the change, so moving it to another category renames it too.
    label: label === defaultChangeLabel(draft) ? '' : label,
    date,
    amount: String(Math.abs(amount)),
    everyCycle,
  }
}

/** Swaps one change for its edited lines, in the same place. Unchanged when they no longer fit. */
export function replaceScenarioChange(
  scenario: ForecastScenario, id: string, lines: readonly ForecastScenarioItem[],
): ForecastScenario {
  const old = changeLines(scenario.items, id)
  if (old.length === 0 || scenario.items.length - old.length + lines.length > FORECAST_MAX_ITEMS) return scenario
  // Lines keep the ids they had, so the row stays the same row.
  const next = lines.map((line, index) => ({ ...line, id: old[index]?.id ?? line.id, ...(old[0].off && { off: true }) }))
  return { ...scenario, items: scenario.items.flatMap(item => item === old[0] ? next : old.includes(item) ? [] : [item]) }
}

/** Leaves one change out of the forecast without losing it, or counts it again. */
export function toggleScenarioChange(scenario: ForecastScenario, id: string): ForecastScenario {
  const lines = changeLines(scenario.items, id)
  if (lines.length === 0) return scenario
  const off = !lines[0].off
  return { ...scenario, items: scenario.items.map(item => lines.includes(item) ? { ...item, off: off || undefined } : item) }
}

/**
 * Undoes one removal: what went between `before` and `after` comes back in its old place, and
 * anything done since stays.
 */
export function restoreRemoved(scenario: ForecastScenario, before: ForecastScenario, after: ForecastScenario): ForecastScenario {
  const current = new Map(scenario.items.map(item => [item.id, item]))
  const kept = new Set(after.items.map(item => item.id))
  const known = new Set(before.items.map(item => item.id))
  const items = [
    ...before.items.flatMap(item => current.get(item.id) ?? (kept.has(item.id) ? [] : [item])),
    ...scenario.items.filter(item => !known.has(item.id)),
  ]
  const skips = before.skippedBills.filter(key => !after.skippedBills.includes(key) && !scenario.skippedBills.includes(key))
  if (items.length > FORECAST_MAX_ITEMS) return scenario
  return {
    ...scenario,
    items,
    skippedBills: [...scenario.skippedBills, ...skips],
    skippedOn: { ...scenario.skippedOn, ...Object.fromEntries(skips.flatMap(key => key in before.skippedOn ? [[key, before.skippedOn[key]]] : [])) },
  }
}

/** Adds every line of one change or none of them, so a move never arrives half-applied. */
export function addScenarioItems(
  scenario: ForecastScenario,
  items: readonly ForecastScenarioItem[],
): ForecastScenario {
  if (scenario.items.length + items.length > FORECAST_MAX_ITEMS) return scenario
  return { ...scenario, items: [...scenario.items, ...items] }
}

/** Removing either half of a move removes the whole move. */
export function removeScenarioItem(scenario: ForecastScenario, id: string): ForecastScenario {
  const gone = changeLines(scenario.items, id)
  return gone.length === 0 ? scenario : { ...scenario, items: scenario.items.filter(item => !gone.includes(item)) }
}

export interface ScenarioChangeRow {
  id: string
  label: string
  date: string
  /** For a move, the amount moved; otherwise the signed amount. */
  amount: number
  detail: string
  isMove: boolean
  everyCycle: boolean
  off: boolean
}

/** One row per change for the scenario list: the two halves of a move read as one. */
export function scenarioChangeRows(items: readonly ForecastScenarioItem[]): ScenarioChangeRow[] {
  const rows: ScenarioChangeRow[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const shared = { id: item.id, label: item.label, date: item.date, everyCycle: item.everyCycle === true, off: item.off === true }
    if (item.transferId) {
      if (seen.has(item.transferId)) continue
      seen.add(item.transferId)
      const pair = items.filter(other => other.transferId === item.transferId)
      const from = pair.find(other => other.amount < 0)
      const to = pair.find(other => other.amount > 0)
      if (from && to) {
        rows.push({
          ...shared, amount: to.amount,
          detail: `${from.bucket} → ${to.bucket}`, isMove: true,
        })
        continue
      }
    }
    rows.push({
      ...shared, amount: item.amount, isMove: false,
      detail: item.bucket === null ? 'Extra income' : item.amount > 0 ? `Into ${item.bucket}` : item.bucket,
    })
  }
  return rows
}

function parseArithmeticAmount(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed || !/^[0-9.()+\-*/×÷−\s]+$/.test(trimmed)) return null
  const amount = evaluateMathString(trimmed)
  return amount !== null && Number.isFinite(amount) ? amount : null
}

/** Blank means "not included", never zero: the forecast reports the figure as unknown. */
export function parseOptionalAmount(value: string): number | null {
  const amount = parseArithmeticAmount(value)
  return amount !== null && amount >= 0 && amount <= FORECAST_MAX_AMOUNT
    ? amount
    : null
}

export function clampCycles(value: number): number {
  if (!Number.isFinite(value)) return FORECAST_DEFAULT_CYCLES
  return Math.min(FORECAST_MAX_CYCLES, Math.max(FORECAST_MIN_CYCLES, Math.round(value)))
}

/** Every what-if and skipped bill goes; the horizon and the two regular amounts stay. */
export function clearWhatIfs(scenario: ForecastScenario): ForecastScenario {
  return { ...scenario, items: [], skippedBills: [], skippedOn: {} }
}

function isScenarioItem(value: unknown): value is ForecastScenarioItem {
  if (!value || typeof value !== 'object') return false
  const item = value as Record<string, unknown>
  return typeof item.id === 'string' && typeof item.label === 'string' && isDateOnly(item.date)
    && typeof item.amount === 'number' && item.amount !== 0 && Math.abs(item.amount) <= FORECAST_MAX_AMOUNT
    && (item.bucket === null || FORECAST_BUCKETS.includes(item.bucket as ForecastBucket))
    && (item.transferId === undefined || (typeof item.transferId === 'string' && item.bucket !== null))
    && [item.everyCycle, item.off].every(flag => flag === undefined || typeof flag === 'boolean')
}

/** A stored move missing one half would silently create or destroy money, so it is dropped whole. */
function completeMoves(items: ForecastScenarioItem[]): ForecastScenarioItem[] {
  const halves = new Map<string, number>()
  for (const item of items) if (item.transferId) halves.set(item.transferId, (halves.get(item.transferId) ?? 0) + 1)
  return items.filter(item => item.transferId === undefined || halves.get(item.transferId) === 2)
}

const optionalAmount = (value: unknown) =>
  typeof value === 'number' && value >= 0 && value <= FORECAST_MAX_AMOUNT ? value : null

/** Reads a draft back defensively: anything unreadable falls back to an empty scenario. */
export function parseScenarioDraft(raw: string | null): ForecastScenario {
  if (!raw) return emptyScenario()
  try {
    const value = JSON.parse(raw) as Record<string, unknown>
    return {
      cycles: clampCycles(typeof value.cycles === 'number' ? value.cycles : FORECAST_DEFAULT_CYCLES),
      incomePerCycle: optionalAmount(value.incomePerCycle),
      everydaySpendingPerCycle: optionalAmount(value.everydaySpendingPerCycle),
      items: Array.isArray(value.items) ? completeMoves(value.items.filter(isScenarioItem).slice(0, FORECAST_MAX_ITEMS)) : [],
      ...parseSkippedBills(value.skippedBills, value.skippedOn),
    }
  } catch {
    return emptyScenario()
  }
}

/** The draft is a per-device convenience only; storage that throws simply keeps nothing. */
export function loadScenarioDraft(account: string, currency: string): ForecastScenario {
  if (!account) return emptyScenario()
  try {
    return parseScenarioDraft(localStorage.getItem(draftKey(account, currency)))
  } catch {
    return emptyScenario()
  }
}

export function saveScenarioDraft(account: string, currency: string, scenario: ForecastScenario): void {
  if (!account) return
  try {
    localStorage.setItem(draftKey(account, currency), JSON.stringify(scenario))
  } catch {
    // Private mode or a full quota: the workspace still works for this visit.
  }
}

export function clearForecastDrafts(): void {
  try {
    const keys = Object.keys(localStorage).filter(key => key.startsWith(DRAFT_KEY))
    for (const key of [...keys, 'financial-app:forecast-scenario:v1']) {
      localStorage.removeItem(key)
    }
  } catch {
    // Storage may be unavailable in private browsing.
  }
}
