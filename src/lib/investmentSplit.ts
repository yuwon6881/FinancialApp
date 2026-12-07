/**
 * A stock split is recorded as its ratio alone: every `splitFrom` units held became `splitTo`
 * units. It moves no money, so the cost basis stays put and the cost of each unit changes. Mirrors
 * `InvestmentsController.SplitRatioError`.
 */

/** Largest part of a ratio the server accepts. */
export const MAX_SPLIT_RATIO_PART = 1_000_000

const ratioPart = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 }).format(value)

/** "2-for-1 split", "1-for-10 reverse split": the wording brokers use, new units first. */
export function splitRatioLabel(splitFrom: number | undefined, splitTo: number | undefined): string {
  if (!splitFrom || !splitTo) return 'Split'
  return `${ratioPart(splitTo)}-for-${ratioPart(splitFrom)} ${splitTo < splitFrom ? 'reverse split' : 'split'}`
}

/** Why a ratio cannot be saved, or null when it can. */
export function splitRatioIssue(splitFrom: number | undefined, splitTo: number | undefined): string | null {
  if (!(splitFrom !== undefined && splitFrom > 0) || !(splitTo !== undefined && splitTo > 0)) {
    return 'Enter how many units became how many.'
  }
  if (splitFrom > MAX_SPLIT_RATIO_PART || splitTo > MAX_SPLIT_RATIO_PART) {
    return 'This split ratio is larger than any supported split.'
  }
  return splitFrom === splitTo ? 'A split must change the number of units.' : null
}
