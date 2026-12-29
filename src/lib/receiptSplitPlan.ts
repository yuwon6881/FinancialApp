/**
 * How one shared receipt is divided, apart from the arithmetic of charges (receiptSplitCalculator).
 *
 * A line is not yours, yours (some or all of its quantity), or shared: a platter three people ate
 * from is a third of the whole line each. A whole bill can also be split evenly between a number of
 * people, which is how most shared meals are settled.
 */
export type LineChoice =
  | { kind: 'none' }
  | { kind: 'mine'; count: number }
  | { kind: 'shared'; people: number }

export const MIN_SHARING_PEOPLE = 2
export const MAX_SHARING_PEOPLE = 30

export const NOT_MINE: LineChoice = { kind: 'none' }

export function clampPeople(people: number): number {
  if (!Number.isFinite(people)) return MIN_SHARING_PEOPLE
  return Math.min(MAX_SHARING_PEOPLE, Math.max(MIN_SHARING_PEOPLE, Math.round(people)))
}

/** The quantity of a line that counts as yours, as the calculator takes it. */
export function selectedQuantity(choice: LineChoice, quantity: number): number {
  const whole = Math.max(1, Math.floor(quantity))
  if (choice.kind === 'mine') return Math.min(whole, Math.max(0, Math.floor(choice.count)))
  if (choice.kind === 'shared') return whole / clampPeople(choice.people)
  return 0
}

/** Mine, from any other state: one of the line, since that is what one person usually had. */
export function takeLine(): LineChoice {
  return { kind: 'mine', count: 1 }
}

export function shareLine(people = MIN_SHARING_PEOPLE): LineChoice {
  return { kind: 'shared', people: clampPeople(people) }
}

const cents = (value: number) => Math.round(value * 100)

/**
 * One person's part of a bill split evenly, to the cent. When the bill does not divide exactly, the
 * cents left over are reported, so the sheet can say who covers them rather than lose them.
 */
export function evenShare(total: number, people: number): { each: number; leftover: number } {
  const count = clampPeople(people)
  const totalCents = cents(total)
  const eachCents = Math.floor(totalCents / count)
  return { each: eachCents / 100, leftover: (totalCents - eachCents * count) / 100 }
}

/**
 * A share in the ledger's currency, or null while no usable rate is entered. A receipt printed in
 * another currency cannot be saved as ringgit at face value, and nothing here guesses a rate.
 */
export function convertedShare(amount: number, rate: number | null): number | null {
  if (rate == null || !Number.isFinite(rate) || rate <= 0) return null
  return cents(amount * rate) / 100
}

/** What everyone else owes you if you paid the whole bill. Never below zero. */
export function othersOwe(billTotal: number, yourShare: number): number {
  return Math.max(0, cents(billTotal) - cents(yourShare)) / 100
}

/** Parses a typed exchange rate, allowing a lone trailing dot while the person is still typing. */
export function parseRate(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{0,9}(?:\.\d{0,8})?$/.test(trimmed) || trimmed === '' || trimmed === '.') return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}
