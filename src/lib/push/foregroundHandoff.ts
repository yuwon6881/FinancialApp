import { buildBackgroundNotification, type BackgroundMessageLike } from './backgroundNotification'

/**
 * Firebase hands a push to the page whenever any window of the app is visible, and shows nothing
 * itself. A visible window that is locked, signed out or still starting has nobody listening, so
 * the reminder vanished. The worker therefore asks, and shows the notification when no window says
 * it will.
 */
const HANDOFF = 'FINANCIALAPP_PUSH_HANDOFF'
const ANSWER_WITHIN_MS = 1_500

type OpenWindow = Pick<WindowClient, 'visibilityState' | 'postMessage'>

function isClaimed(windows: readonly OpenWindow[]): Promise<boolean> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), ANSWER_WITHIN_MS)
    for (const window of windows) {
      const channel = new MessageChannel()
      channel.port1.onmessage = () => { clearTimeout(timer); resolve(true) }
      window.postMessage({ type: HANDOFF }, [channel.port2])
    }
  })
}

/** Worker side: shows a push that Firebase gave to visible windows none of which will show it. */
export async function showUnclaimedPush(
  message: BackgroundMessageLike | undefined,
  windows: readonly OpenWindow[],
  show: (title: string, options: NotificationOptions) => Promise<void>,
): Promise<void> {
  const visible = windows.filter(window => window.visibilityState === 'visible')
  // With nothing visible Firebase runs its background handler, which shows the notification.
  if (!message || visible.length === 0) return
  const built = buildBackgroundNotification(message)
  if (!built || await isClaimed(visible)) return
  await show(built.title, built.options)
}

/** Page side: while this runs, this window shows pushes itself whenever it is on screen. */
export function claimForegroundPushes(): () => void {
  const answer = (event: MessageEvent) => {
    if (event.data?.type === HANDOFF && document.visibilityState === 'visible') event.ports[0]?.postMessage(true)
  }
  navigator.serviceWorker.addEventListener('message', answer)
  return () => navigator.serviceWorker.removeEventListener('message', answer)
}

/**
 * Opens a tapped notification in the window used last, or in a new one. The browser refuses to
 * steer a window this worker does not control yet, such as one opened before the worker was
 * installed, so a refusal moves on instead of leaving the tap without a result.
 */
export async function openFromNotification(
  url: string,
  windows: readonly Pick<WindowClient, 'url' | 'navigate'>[],
  openWindow: (url: string) => Promise<WindowClient | null>,
): Promise<WindowClient | null> {
  const { origin } = new URL(url)
  for (const window of windows) {
    if (new URL(window.url).origin !== origin) continue
    const steered = await window.navigate(url).catch(() => null)
    if (steered) return steered.focus()
  }
  return openWindow(url)
}
