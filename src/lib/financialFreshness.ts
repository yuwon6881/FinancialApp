import { REFRESH_SLICES, type RefreshSlice } from './refreshSlices'

// What the server said about how recent each part on this device is. Its answers carry a mark that
// starts with the account's revision; sending the mark back gets only the parts that moved since.
// A part with no mark has not come from the shared load yet, or can no longer be trusted.

/** Left out of a bootstrap. Each loads itself the first time something shows it. */
const LOADED_ON_DEMAND: readonly RefreshSlice[] = ['loans', 'investments', 'documents']
const BOOTSTRAPPED = REFRESH_SLICES.filter(slice => !LOADED_ON_DEMAND.includes(slice))

const marks = new Map<RefreshSlice, string>()
const unannounced = new Set<RefreshSlice>()

/** Revision, day and price time only ever grow, so a mark that is lower in any of them is older. */
function isOlder(mark: string, than: string): boolean {
  const other = than.split('.')
  return mark.split('.').slice(0, 3).some((part, index) => Number(part) < Number(other[index]))
}

/** The mark every part on this device is at least as recent as; undefined when nothing can be compared. */
export function sharedFreshness(): string | undefined {
  // The ledger period is part of the mark, so on a tie the core's own one describes this screen.
  let oldest = marks.get('core')
  for (const mark of marks.values()) if (!oldest || isOlder(mark, oldest)) oldest = mark
  return oldest
}

/** The parts a refresh has to return whether they changed or not. */
export function slicesWithoutFreshness(): RefreshSlice[] {
  return REFRESH_SLICES.filter(slice => !marks.has(slice))
}

/** The same, without the parts that load themselves. Only an interrupted bootstrap leaves any. */
export function interruptedSlices(): RefreshSlice[] {
  return BOOTSTRAPPED.filter(slice => !marks.has(slice))
}

/** Whether the ledger and its totals on this device came from the server since the app was opened. */
export const hasServerCore = () => marks.has('core')

/** Whether everything this device has loaded already includes the change the live connection reports. */
export function holdsRevision(revision: string): boolean {
  return interruptedSlices().length === 0
    && [...marks.values()].every(mark => Number.parseInt(mark) >= Number(revision))
}

/** Moving to another cycle can show its saved copy first, so the core is unknown until this answers. */
export function noteBootstrapStarted(): void {
  marks.delete('core')
}

export function noteBootstrap(freshness: string | undefined): void {
  if (!freshness) return forgetFreshness()
  // A full load does not say what it picked up, so views outside it hear that anything may have moved.
  const before = marks.get('categories')
  if (before && isOlder(before, freshness)) REFRESH_SLICES.forEach(slice => unannounced.add(slice))
  for (const slice of BOOTSTRAPPED) marks.set(slice, freshness)
}

/**
 * @param changed What the server found newer than the mark it was sent. Undefined when it could not
 * compare, and then only the returned parts are known to be this recent.
 */
export function noteRefresh(
  freshness: string | undefined,
  returned: readonly RefreshSlice[],
  changed: readonly RefreshSlice[] | undefined,
): void {
  if (!freshness) return forgetFreshness()
  for (const slice of changed ? [...marks.keys(), ...returned] : returned) marks.set(slice, freshness)
  changed?.forEach(slice => unannounced.add(slice))
}

/** Parts that moved since views outside the shared load were last told. Reading them clears them. */
export function takeUnannouncedSlices(): RefreshSlice[] {
  const slices = [...unannounced]
  unannounced.clear()
  return slices
}

export function forgetFreshness(): void {
  marks.clear()
  unannounced.clear()
}
