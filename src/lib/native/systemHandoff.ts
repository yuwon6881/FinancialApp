/**
 * Tracks OS-level pickers and sheets that FinancialApp itself opens on native platforms
 * (file picker, camera, share sheet). Android briefly backgrounds the Capacitor Activity while
 * those system surfaces are on screen; locking the app gate on return would both prompt for
 * biometrics again and unmount the sheet/input that is about to receive the user's result.
 *
 * Leaving the app for Settings, another app, or the home screen never enters this state, so
 * normal backgrounding still locks on resume.
 */

const FILE_PICKER_OPEN_TIMEOUT_MS = 3000

type FilePickerHandoffState = 'idle' | 'opening' | 'backgrounded'

let activeScopedHandoffs = 0
let filePickerState: FilePickerHandoffState = 'idle'
let filePickerTimeout: ReturnType<typeof setTimeout> | null = null
let cleanupFilePickerListeners: (() => void) | null = null

function clearFilePickerHandoff(): void {
  if (filePickerTimeout !== null) {
    clearTimeout(filePickerTimeout)
    filePickerTimeout = null
  }
  cleanupFilePickerListeners?.()
  cleanupFilePickerListeners = null
  filePickerState = 'idle'
}

/**
 * Brackets an async native handoff (camera, share sheet) so Android's pause/resume around that
 * system activity does not lock the app gate on return.
 */
export async function withNativeSystemHandoff<T>(operation: () => Promise<T>): Promise<T> {
  activeScopedHandoffs += 1
  try {
    return await operation()
  } finally {
    activeScopedHandoffs = Math.max(0, activeScopedHandoffs - 1)
  }
}

/**
 * Opens a hidden `<input type="file">` while exempting the resulting Android system picker
 * transition from the native resume lock. Must be called synchronously inside a user gesture.
 */
export function openNativeFilePicker(input: HTMLInputElement | null | undefined): void {
  if (!input) return
  clearFilePickerHandoff()
  filePickerState = 'opening'
  const finish = () => clearFilePickerHandoff()
  input.addEventListener('change', finish, { once: true })
  input.addEventListener('cancel', finish, { once: true })
  cleanupFilePickerListeners = () => {
    input.removeEventListener('change', finish)
    input.removeEventListener('cancel', finish)
  }
  // If the click never backgrounds the native Activity (for example on desktop web, or if the OS
  // declined to open a picker), clear the pending flag so a later background trip still locks.
  filePickerTimeout = setTimeout(clearFilePickerHandoff, FILE_PICKER_OPEN_TIMEOUT_MS)
  input.click()
}

/**
 * Advances native handoff state on Capacitor `appStateChange` and reports whether this transition
 * belongs to an in-app system handoff that should not arm the resume lock.
 */
export function consumeNativeSystemHandoff(isActive: boolean): boolean {
  if (!isActive) {
    if (filePickerState === 'opening') {
      if (filePickerTimeout !== null) {
        clearTimeout(filePickerTimeout)
        filePickerTimeout = null
      }
      filePickerState = 'backgrounded'
      return true
    }
    if (filePickerState === 'backgrounded') return true
    return activeScopedHandoffs > 0
  }

  if (filePickerState !== 'idle') {
    clearFilePickerHandoff()
  }
  return activeScopedHandoffs > 0
}

/** Test-only reset to keep module state isolated across test cases. */
export function resetNativeSystemHandoffForTests(): void {
  activeScopedHandoffs = 0
  clearFilePickerHandoff()
}
