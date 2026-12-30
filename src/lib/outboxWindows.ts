/**
 * The browser tab and the home screen app are two windows over one stored queue of unsent changes.
 * What they need from each other: which operations the other one is sending right now, and that only
 * one of them sends at a time.
 */
import type { QueuedOp } from './outbox'

const DRAIN_LOCK = 'financial-outbox-drain'
export const IN_FLIGHT_KEY = 'outbox_in_flight'
/** Past this the other window is taken to be gone or suspended by the phone, and its turn is over. */
const HOLDER_SILENCE_MS = 60_000

interface InFlightNote { ids: string[]; at: number }

function readInFlight(): InFlightNote | null {
  try {
    const note = JSON.parse(localStorage.getItem(IN_FLIGHT_KEY) ?? 'null') as Partial<InFlightNote> | null
    return note && Array.isArray(note.ids) && typeof note.at === 'number' ? { ids: note.ids.map(String), at: note.at } : null
  } catch {
    return null
  }
}

/**
 * Operations some window is sending. An edit of one of these has to wait behind it as its own
 * change: folded into an operation already on its way, it would vanish with it. A note left by a
 * window that was closed half way only costs that folding, never an edit.
 */
export function inFlightOperationIds(own?: ReadonlySet<string>): ReadonlySet<string> | undefined {
  const noted = readInFlight()?.ids
  return noted?.length ? new Set([...own ?? [], ...noted]) : own
}

export function noteInFlightOperations(ids: ReadonlySet<string> | undefined): void {
  try {
    if (ids?.size) localStorage.setItem(IN_FLIGHT_KEY, JSON.stringify({ ids: [...ids], at: Date.now() }))
    else localStorage.removeItem(IN_FLIGHT_KEY)
  } catch {
    // A full device still sends; the other window then only knows what it read before.
  }
}

/** Runs `drain` once no other window is sending. Where the browser has no locks it simply runs. */
export async function withDrainTurn(drain: () => Promise<void>): Promise<void> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  if (!locks) return drain()
  for (;;) {
    const waiting = new AbortController()
    const timer = setTimeout(() => waiting.abort(), HOLDER_SILENCE_MS)
    let started = false
    try {
      await locks.request(DRAIN_LOCK, { signal: waiting.signal }, async () => {
        started = true
        clearTimeout(timer)
        await drain()
      })
      return
    } catch (error) {
      clearTimeout(timer)
      if (started) throw error
      const note = readInFlight()
      if (waiting.signal.aborted && note && Date.now() - note.at < HOLDER_SILENCE_MS) continue
      return drain()
    }
  }
}

export interface AdoptedOperations {
  /** The queue as it now stands: the other window's, plus anything this one could not store. */
  ops: QueuedOp[]
  /** Operations this window still had that the other one has finished with. */
  finished: QueuedOp[]
}

/** Brings this window's copy up to what another window stored. `known` is what this one last read or wrote. */
export function adoptOperations(
  own: readonly QueuedOp[],
  known: readonly QueuedOp[],
  stored: readonly QueuedOp[],
): AdoptedOperations {
  const knownIds = new Set(known.map(op => op.id))
  const storedIds = new Set(stored.map(op => op.id))
  const missing = own.filter(op => !storedIds.has(op.id))
  return {
    ops: [...stored, ...missing.filter(op => !knownIds.has(op.id))],
    finished: missing.filter(op => knownIds.has(op.id)),
  }
}
