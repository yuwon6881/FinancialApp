// Backing store for useFormDraft (see useFormDraft.ts). All in-progress modal
// field values live in a single localStorage blob keyed by modalId, so the
// auth flow (App.tsx) can back up/restore ALL of them generically without
// knowing which modals exist -- a new modal that adopts useFormDraft is
// covered automatically, no changes needed here or in App.tsx.
const STORAGE_KEY = 'modal_drafts'
const BACKUP_KEY = 'modal_drafts_backup'

/**
 * How long a typed value may wait in memory before it is written. Counted from the first unwritten
 * keystroke and never restarted, so a crash in the middle of a long burst loses this much at most.
 */
const WRITE_DELAY_MS = 300

type DraftMap = Record<string, unknown>

/** Values typed since the last write. Every read below sees them, so the delay is invisible. */
const unwritten = new Map<string, unknown>()
let writeTimer: ReturnType<typeof setTimeout> | undefined
let isWatchingPage = false

function readAll(): DraftMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

/** False when storage is full or blocked. Losing a draft must not take the open form down with it. */
function writeAll(map: DraftMap): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map))
    return true
  } catch (error) {
    console.warn('Could not keep the half-typed form on this device.', error)
    return false
  }
}

function cancelScheduledWrite(): void {
  clearTimeout(writeTimer)
  writeTimer = undefined
}

/** Writes whatever is still waiting. Called when a form goes away, and before the page can. */
export function flushModalDrafts(): void {
  cancelScheduledWrite()
  if (unwritten.size === 0) return
  // Read back rather than kept in memory: another window writes to the same blob.
  if (writeAll({ ...readAll(), ...Object.fromEntries(unwritten) })) unwritten.clear()
}

/** A phone drops a hidden page without another word, so hiding is the last moment to write. */
function writeBeforePageHides(): void {
  if (isWatchingPage || typeof document === 'undefined') return
  isWatchingPage = true
  window.addEventListener('pagehide', flushModalDrafts)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushModalDrafts()
  })
}

export function getModalDraft<T>(modalId: string): T | undefined {
  if (unwritten.has(modalId)) return unwritten.get(modalId) as T | undefined
  return readAll()[modalId] as T | undefined
}

/**
 * Keeps a form's values. Called on every keystroke, and the blob is read, parsed and written
 * synchronously, so the write itself waits for a short pause in the typing.
 */
export function setModalDraft<T>(modalId: string, value: T): void {
  unwritten.set(modalId, value)
  writeBeforePageHides()
  writeTimer ??= setTimeout(flushModalDrafts, WRITE_DELAY_MS)
}

export function clearModalDraft(modalId: string): void {
  unwritten.delete(modalId)
  const all = readAll()
  if (!(modalId in all)) return
  delete all[modalId]
  writeAll(all)
}

// Called from App.tsx's handleLogout/handleLoginSuccess, exactly like the
// pending-ops/draft-transactions/failed-ops backups -- owner-tagged so a
// different user logging in on the same device never sees someone else's
// half-typed form.
export function backupModalDraftsOnLogout(owner: string): void {
  // The last keystrokes before a forced logout are the ones this exists for.
  const drafts = { ...readAll(), ...Object.fromEntries(unwritten) }
  if (Object.keys(drafts).length === 0) return
  localStorage.setItem(BACKUP_KEY, JSON.stringify({ owner, raw: JSON.stringify(drafts) }))
}

export function restoreModalDraftsOnLogin(newUsername: string): void {
  const backupRaw = localStorage.getItem(BACKUP_KEY)
  if (!backupRaw) return
  try {
    const parsed = JSON.parse(backupRaw)
    if (parsed && parsed.owner === newUsername && typeof parsed.raw === 'string') {
      localStorage.setItem(STORAGE_KEY, parsed.raw)
    }
  } catch (e) {
    console.error('Failed to parse backed up modal drafts:', e)
  }
  localStorage.removeItem(BACKUP_KEY)
}

export function clearAllModalDrafts(): void {
  cancelScheduledWrite()
  unwritten.clear()
  localStorage.removeItem(STORAGE_KEY)
}
