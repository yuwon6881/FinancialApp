// The most a salary's top-up may be. Mirrors `StabilityReloadLedger.LargestTopUp` on the server and
// is pinned by `parity/stability-top-up.cases.json`.

import { compareIdsOrdinal } from './ordinalCompare'
import {
  replayStabilityReload,
  type StabilityReloadMovement,
  type StabilityReloadOpening,
  type StabilityReloadPlanPoint,
} from './stabilityRecoveryReplay'

/** Everything a cycle's replay starts from, so it can be run again with one more movement. */
export interface StabilityReloadPosition {
  opening: StabilityReloadOpening
  openingBalance: number
  target: number
  movements: StabilityReloadMovement[]
  planPoints?: StabilityReloadPlanPoint[]
}

const roundCents = (value: number) => Math.round(value * 100) / 100

/**
 * What the salary already put back, plus whatever more takes its own amount off what is owed.
 *
 * It is replayed rather than taken as "owed less the ordinary share", because an edited salary keeps
 * its posting time. Its share repays nothing recorded after it, so the top-up has more to cover, and
 * a top-up that only stands in for a later put-back lowers nothing at all.
 */
export function largestTopUp({ withoutSalary, salary, ceiling, held }: {
  /** The cycle as if this salary had never been recorded. */
  withoutSalary: StabilityReloadPosition
  /** The salary with its ordinary Stability share, in whole cents, and no top-up. */
  salary: { id: string; date: string; postedAt?: string; share: number }
  /** What the salary and the target leave room for. */
  ceiling: number
  /** The top-up the salary was saved with, which saving it again must not take back. */
  held: number
}): { amount: number; clearsWhatIsOwed: boolean } {
  const most = Math.floor(Math.max(0, ceiling) * 100 + 1e-6) / 100
  const kept = Math.min(most, Math.max(0, held))
  const { opening, openingBalance, target, movements, planPoints } = withoutSalary

  const owedWith = (topUp: number) => {
    const inflow = roundCents(salary.share + topUp)
    const withSalary = [...movements, {
      id: salary.id, date: salary.date, postedAt: salary.postedAt, change: inflow, repayment: inflow, topUp, marked: false,
    }].sort((left, right) =>
      compareIdsOrdinal(left.date, right.date) ||
      compareIdsOrdinal(left.postedAt ?? '', right.postedAt ?? '') ||
      compareIdsOrdinal(left.id ?? '', right.id ?? ''))
    return replayStabilityReload(opening, openingBalance, target, withSalary, planPoints).outstanding
  }

  const owed = owedWith(kept)
  let more = roundCents(Math.min(owed, most - kept))
  let left = owedWith(kept + more)
  while (more > 0) {
    const lowered = Math.max(0, roundCents(owed - left))
    if (lowered >= more) break
    more = lowered
    left = owedWith(roundCents(kept + more))
  }
  return { amount: roundCents(kept + more), clearsWhatIsOwed: left <= 0 }
}
