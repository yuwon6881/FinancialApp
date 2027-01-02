import { describe, expect, it } from 'vitest'
import type { CashFlowForecast, ForecastCycle, ForecastScenario, ForecastScenarioItem } from '../types'
import { FORECAST_MAX_SKIPPED_BILLS, pruneSkippedBills, toggleSkippedBill } from './forecastSkippedBills'
import {
  addScenarioItems,
  buildScenarioChange,
  clampCycles,
  clearWhatIfs,
  draftOfChange,
  emptyScenario,
  FORECAST_MAX_ITEMS,
  formatForecastSpan,
  loadScenarioDraft,
  parseOptionalAmount,
  parseScenarioDraft,
  removeScenarioItem,
  replaceScenarioChange,
  restoreRemoved,
  saveScenarioDraft,
  scenarioChangeRows,
  toggleScenarioChange,
  type ScenarioChangeDraft,
} from './forecastScenario'

/** Ids in the order they are asked for. */
const ids = () => { let next = 0; return () => `id-${++next}` }
const change = (draft: Partial<ScenarioChangeDraft>): ScenarioChangeDraft =>
  ({ kind: 'spend', label: 'x', date: '2026-12-10', amount: '10', bucket: 'Essentials', toBucket: 'Rewards', everyCycle: false, ...draft })
const lines = (draft: Partial<ScenarioChangeDraft>, newId = ids()) => buildScenarioChange(change(draft), newId) as ForecastScenarioItem[]

describe('buildScenarioChange', () => {
  it('turns spending into a negative amount from the chosen bucket', () => {
    expect(lines({ label: ' Tooth crown ', amount: '1800' }))
      .toEqual([{ id: 'id-1', label: 'Tooth crown', date: '2026-12-10', amount: -1800, bucket: 'Essentials' }])
  })

  it('keeps extra income positive and unassigned so it is split like a salary', () => {
    expect(lines({ kind: 'income', label: 'Rebate', date: '2027-01-05', amount: '915.005' }))
      .toEqual([{ id: 'id-1', label: 'Rebate', date: '2027-01-05', amount: 915.01, bucket: null }])
  })

  it('names a change for the user, and marks one that repeats', () => {
    expect(lines({ label: '' })[0].label).toBe('Essentials spending')
    expect(lines({ kind: 'add', label: ' ', bucket: 'Rewards' })[0].label).toBe('Money into Rewards')
    expect(lines({ kind: 'income', label: '' })[0].label).toBe('Extra income')
    expect(lines({ kind: 'move', everyCycle: true }).map(line => line.everyCycle)).toEqual([true, true])
    expect(lines({})[0]).not.toHaveProperty('everyCycle')
  })

  it.each([
    [{ date: '' }, 'Pick a date.'],
    [{ date: '2026-02-30' }, 'Pick a date.'],
    [{ amount: '0' }, 'Enter an amount above zero.'],
    [{ amount: 'abc' }, 'Enter an amount above zero.'],
    [{ amount: '0.001' }, 'Enter an amount above zero.'],
    [{ amount: '100000001' }, 'Enter an amount of 100,000,000 or less.'],
    [{ label: 'x'.repeat(81) }, 'Keep the name under 80 characters.'],
  ])('explains why %o cannot be added', (draft, message) => {
    expect(buildScenarioChange(change(draft), ids())).toBe(message)
  })
})

describe('editing a change in place', () => {
  const newId = ids()
  const scenario: ForecastScenario = {
    ...emptyScenario(),
    items: [
      ...lines({ label: 'Crown', amount: '1800' }, newId),
      ...lines({ kind: 'move', label: '', amount: '500.5', bucket: 'Rewards', toBucket: 'Essentials', everyCycle: true }, newId),
      ...lines({ kind: 'income', label: 'Bonus' }, newId),
    ],
  }
  const [crown, moveOut, moveIn] = scenario.items

  it('opens either half of a move as the form that made it', () => {
    const draft = { kind: 'move', label: '', date: '2026-12-10', amount: '500.5', bucket: 'Rewards', toBucket: 'Essentials', everyCycle: true }
    expect(draftOfChange(scenario.items, moveOut.id)).toEqual(draft)
    expect(draftOfChange(scenario.items, moveIn.id)).toEqual(draft)
    expect(draftOfChange(scenario.items, crown.id)).toMatchObject({ kind: 'spend', label: 'Crown', amount: '1800', bucket: 'Essentials' })
    expect(draftOfChange(scenario.items, scenario.items[3].id)).toMatchObject({ kind: 'income', label: 'Bonus' })
    expect(draftOfChange(scenario.items, 'gone')).toBeNull()
  })

  it('saves over the change where it stands, even when it becomes a move', () => {
    const edited = replaceScenarioChange(scenario, crown.id, lines({ kind: 'move', label: '', amount: '20' }, ids()))
    expect(edited.items.map(item => [item.label, item.amount])).toEqual([
      ['Move Essentials to Rewards', -20], ['Move Essentials to Rewards', 20],
      ['Move Rewards to Essentials', -500.5], ['Move Rewards to Essentials', 500.5], ['Bonus', 10],
    ])
    expect(edited.items[0].id).toBe(crown.id)
    expect(replaceScenarioChange(scenario, 'gone', [])).toBe(scenario)
    const full = { ...scenario, items: [crown, ...Array.from({ length: FORECAST_MAX_ITEMS - 1 }, (_, index) => ({ ...crown, id: `f${index}` }))] }
    expect(replaceScenarioChange(full, crown.id, lines({ kind: 'move' }))).toBe(full)
  })

  it('switches a whole move off and on, and an edit keeps it off', () => {
    const off = toggleScenarioChange(scenario, moveIn.id)
    expect(off.items.map(item => item.off === true)).toEqual([false, true, true, false])
    expect(scenarioChangeRows(off.items).map(row => row.off)).toEqual([false, true, false])
    expect(replaceScenarioChange(off, moveOut.id, lines({})).items[1].off).toBe(true)
    expect(toggleScenarioChange(off, moveOut.id).items.some(item => item.off)).toBe(false)
  })

  it('undoes a removal without losing what was done since', () => {
    const before = toggleSkippedBill(scenario, 'gym:2026-12-05', '2026-11-23')
    const removed = removeScenarioItem(before, moveOut.id)
    const since = addScenarioItems(toggleScenarioChange(removed, crown.id), lines({ label: 'Later' }, () => 'later'))
    const undone = restoreRemoved(since, before, removed)
    expect(undone.items.map(item => item.label)).toEqual(['Crown', 'Move Rewards to Essentials', 'Move Rewards to Essentials', 'Bonus', 'Later'])
    expect(undone.items[0].off).toBe(true)

    const cleared = clearWhatIfs(before)
    expect(restoreRemoved(cleared, before, cleared)).toEqual(before)
  })

  it('keeps switched-off and repeating changes in the saved draft', () => {
    const stored = toggleScenarioChange(scenario, crown.id)
    expect(parseScenarioDraft(JSON.stringify(stored))).toEqual(stored)
    expect(parseScenarioDraft(JSON.stringify({ ...stored, items: [{ ...crown, off: 'yes' }] })).items).toEqual([])
  })
})

describe('scenario edits', () => {
  const item = { id: 'a', label: 'Crown', date: '2026-12-10', amount: -1800, bucket: 'Essentials' as const }

  it('adds and removes what-if items without touching the rest', () => {
    const added = addScenarioItems(emptyScenario(), [item])
    expect(added.items).toEqual([item])
    expect(removeScenarioItem(added, 'a').items).toEqual([])
  })

  it('stops adding at the item limit', () => {
    let scenario = emptyScenario()
    for (let index = 0; index < FORECAST_MAX_ITEMS + 3; index++) scenario = addScenarioItems(scenario, [{ ...item, id: String(index) }])
    expect(scenario.items).toHaveLength(FORECAST_MAX_ITEMS)
  })

  it('toggles a skipped bill on and off', () => {
    const skipped = toggleSkippedBill(emptyScenario(), 'gym:2026-12-05', '2026-11-23')
    expect(skipped.skippedBills).toEqual(['gym:2026-12-05'])
    expect(skipped.skippedOn).toEqual({ 'gym:2026-12-05': '2026-11-23' })
    const included = toggleSkippedBill(skipped, 'gym:2026-12-05', '2026-11-23')
    expect(included.skippedBills).toEqual([])
    expect(included.skippedOn).toEqual({})
  })

  it('stops skipping at the limit the server accepts', () => {
    let scenario = emptyScenario()
    for (let index = 0; index < FORECAST_MAX_SKIPPED_BILLS + 2; index++) {
      scenario = toggleSkippedBill(scenario, `bill-${index}:2026-12-05`, '2026-11-23')
    }
    expect(scenario.skippedBills).toHaveLength(FORECAST_MAX_SKIPPED_BILLS)
    const stored = JSON.stringify({ ...emptyScenario(), skippedBills: Array.from({ length: 250 }, (_, index) => `b${index}:2026-12-05`) })
    expect(parseScenarioDraft(stored).skippedBills).toHaveLength(FORECAST_MAX_SKIPPED_BILLS)
  })
})

describe('pruneSkippedBills', () => {
  const forecastFor = (today: string, horizonEnd: string, skipped: string[]): CashFlowForecast => ({
    today,
    stabilityTarget: 0,
    skippedBills: skipped.map(sourceId => ({ date: today, amount: -10, bucket: 'Essentials', label: 'Bill', sourceId })),
    forecast: {
      cycles: [{ end: horizonEnd } as ForecastCycle],
      incomeKnown: false,
      everydaySpendingIncluded: false,
      stabilityTargetReachedOn: null,
    },
  })
  const skipping = (keys: string[], skippedOn: Record<string, string> = {}): ForecastScenario =>
    ({ ...emptyScenario(), skippedBills: keys, skippedOn })

  it('drops skips the forecast no longer has, such as a bill since paid or deleted', () => {
    const scenario = skipping(['gym:2026-12-05', 'old:2026-12-01'], { 'gym:2026-12-05': '2026-11-23', 'old:2026-12-01': '2026-11-20' })

    const pruned = pruneSkippedBills(scenario, forecastFor('2026-11-23', '2027-03-27', ['gym:2026-12-05']))

    expect(pruned.skippedBills).toEqual(['gym:2026-12-05'])
    expect(pruned.skippedOn).toEqual({ 'gym:2026-12-05': '2026-11-23' })
  })

  it('keeps skips beyond a shorter horizon, so changing the cycle count loses nothing', () => {
    const scenario = skipping(['gym:2027-06-05'], { 'gym:2027-06-05': '2026-11-23' })

    expect(pruneSkippedBills(scenario, forecastFor('2026-11-23', '2027-03-27', []))).toBe(scenario)
  })

  it('brings back a bill skipped while upcoming once it falls overdue', () => {
    const scenario = skipping(['rent:2026-12-01'], { 'rent:2026-12-01': '2026-11-23' })

    // Unpaid on 2 December, so the server still reports the overdue bill as skipped.
    const pruned = pruneSkippedBills(scenario, forecastFor('2026-12-02', '2027-03-27', ['rent:2026-12-01']))

    expect(pruned.skippedBills).toEqual([])
  })

  it('keeps a bill that was already overdue when it was skipped', () => {
    const scenario = skipping(['rent:2026-11-01'], { 'rent:2026-11-01': '2026-11-23' })

    expect(pruneSkippedBills(scenario, forecastFor('2026-12-02', '2027-03-27', ['rent:2026-11-01']))).toBe(scenario)
  })

  it('keeps an interest-only loan’s final balance skip under the same date rules', () => {
    const key = 'loan:2027-01-01~final'
    const scenario = skipping([key], { [key]: '2026-11-23' })

    expect(pruneSkippedBills(scenario, forecastFor('2026-11-23', '2027-03-27', [key]))).toBe(scenario)
  })
})

describe('amount and cycle inputs', () => {
  it('treats a blank amount as not included rather than zero', () => {
    expect(parseOptionalAmount('')).toBeNull()
    expect(parseOptionalAmount('-5')).toBeNull()
    expect(parseOptionalAmount('0')).toBe(0)
    expect(parseOptionalAmount('4800.456')).toBe(4800.46)
    expect(parseOptionalAmount('4000+800')).toBe(4800)
    expect(parseOptionalAmount('12.5*3')).toBe(37.5)
    expect(parseOptionalAmount('12abc')).toBeNull()
  })

  it('keeps the horizon between 1 and 12 cycles', () => {
    expect(clampCycles(0)).toBe(1)
    expect(clampCycles(30)).toBe(12)
    expect(clampCycles(Number.NaN)).toBe(4)
  })
})

describe('parseScenarioDraft', () => {
  it('falls back to an empty scenario for missing or broken drafts', () => {
    expect(parseScenarioDraft(null)).toEqual(emptyScenario())
    expect(parseScenarioDraft('{not json')).toEqual(emptyScenario())
  })

  it('keeps valid parts and drops malformed items', () => {
    const draft = JSON.stringify({
      cycles: 6,
      incomePerCycle: 4800,
      everydaySpendingPerCycle: 'lots',
      items: [{ id: 'a', label: 'Crown', date: '2026-12-10', amount: -1800, bucket: 'Essentials' }, { id: 'b', bucket: 'Savings' }],
      skippedBills: ['gym:2026-12-05', 4],
    })
    expect(parseScenarioDraft(draft)).toEqual({
      cycles: 6,
      incomePerCycle: 4800,
      everydaySpendingPerCycle: null,
      items: [{ id: 'a', label: 'Crown', date: '2026-12-10', amount: -1800, bucket: 'Essentials' }],
      skippedBills: ['gym:2026-12-05'],
      skippedOn: {},
    })
  })

  it('only restores an on-device draft for the same account and currency', () => {
    const draft = { ...emptyScenario(), incomePerCycle: 4800 }
    saveScenarioDraft('alex', 'MYR', draft)

    expect(loadScenarioDraft('alex', 'MYR')).toEqual(draft)
    expect(loadScenarioDraft('other', 'MYR')).toEqual(emptyScenario())
    expect(loadScenarioDraft('alex', 'USD')).toEqual(emptyScenario())
    localStorage.clear()
  })
})

describe('moving money between buckets', () => {
  const move = change({ kind: 'move', label: '', date: '2026-12-28', amount: '1000', bucket: 'Rewards', toBucket: 'Essentials' })

  it('adds two linked lines that leave the total unchanged and names itself', () => {
    const items = buildScenarioChange(move, ids())
    expect(items).toEqual([
      { id: 'id-2', label: 'Move Rewards to Essentials', date: '2026-12-28', amount: -1000, bucket: 'Rewards', transferId: 'id-1' },
      { id: 'id-3', label: 'Move Rewards to Essentials', date: '2026-12-28', amount: 1000, bucket: 'Essentials', transferId: 'id-1' },
    ])
    expect(buildScenarioChange({ ...move, toBucket: 'Rewards' }, ids())).toBe('Choose two different categories.')
  })

  it('adds money straight into one bucket without splitting it', () => {
    expect(buildScenarioChange({ ...move, kind: 'add', label: 'Gift' }, ids()))
      .toEqual([{ id: 'id-1', label: 'Gift', date: '2026-12-28', amount: 1000, bucket: 'Rewards' }])
  })

  it('shows a move as one row and removes both halves together', () => {
    const items = buildScenarioChange(move, ids()) as ForecastScenarioItem[]
    const scenario = addScenarioItems(emptyScenario(), items)
    expect(scenarioChangeRows(scenario.items)).toEqual([
      { id: 'id-2', label: 'Move Rewards to Essentials', date: '2026-12-28', amount: 1000, detail: 'Rewards → Essentials', isMove: true, everyCycle: false, off: false },
    ])
    expect(removeScenarioItem(scenario, 'id-3').items).toEqual([])
  })

  it('never adds half a move when only one line fits, and drops a stored half', () => {
    const full = { ...emptyScenario(), items: Array.from({ length: 49 }, (_, index) =>
      ({ id: `x${index}`, label: 'x', date: '2026-12-10', amount: -1, bucket: 'Essentials' as const })) }
    expect(addScenarioItems(full, buildScenarioChange(move, ids()) as ForecastScenarioItem[]).items).toHaveLength(49)
    const [half] = buildScenarioChange(move, ids()) as ForecastScenarioItem[]
    expect(parseScenarioDraft(JSON.stringify({ ...emptyScenario(), items: [half] })).items).toEqual([])
  })

  it('clears every what-if, move and skipped bill at once, and keeps the regular amounts', () => {
    let scenario: ForecastScenario = { ...emptyScenario(), cycles: 6, incomePerCycle: 4800, everydaySpendingPerCycle: 900 }
    scenario = addScenarioItems(scenario, buildScenarioChange(move, ids()) as ForecastScenarioItem[])
    scenario = toggleSkippedBill(scenario, 'gym:2026-12-05', '2026-11-23')
    expect(clearWhatIfs(scenario)).toEqual({ ...emptyScenario(), cycles: 6, incomePerCycle: 4800, everydaySpendingPerCycle: 900 })
  })

  it('names a cycle by its own days, even across New Year', () => {
    const span = formatForecastSpan('2026-12-28', '2027-01-27')
    expect(span).toMatch(/28/)
    expect(span).toMatch(/27/)
    expect(span).not.toMatch(/202/)
  })
})
