import { useEffect, useState } from 'react'
import { ChevronDown, CircleAlert, CloudOff } from 'lucide-react'
import { LaunchReady } from '../app/LaunchReady'
import { leaveForNewerVersion, moveToNewestVersion, openNewestVersion, runningBuild } from '../lib/appUpdate'
import { clearDisposableFinancialCaches } from '../lib/cache'
import { isChunkLoadError } from '../lib/chunkLoadError'
import { hasUnsavedWork } from '../lib/pageIdle'
import { cn } from '../lib/utils'
import { AppLogo } from './ui/AppLogo'
import { Button } from './ui/Button'
import { Panel } from './ui/Panel'

interface ErrorViewProps {
  error: Error
  /** `screen` when nothing else is left of the app, `inline` for one page or section of it. */
  variant: 'screen' | 'inline'
  /** Trying again already brought the same problem back. */
  retryFailed: boolean
  onRetry: () => void
}

const RELOADED_AT = 'error-view-reloaded-at'
/** A crash this soon after a reload is the same one coming back. */
const SAME_CRASH_MS = 2 * 60_000

function reloadedJustNow(): boolean {
  try {
    return Date.now() - Number(sessionStorage.getItem(RELOADED_AT) ?? 0) < SAME_CRASH_MS
  } catch {
    return false
  }
}

function rememberReload() {
  try {
    sessionStorage.setItem(RELOADED_AT, String(Date.now()))
  } catch { /* The next crash then offers a plain reload again. */ }
}

interface Message {
  title: string
  text: string
  /** Left out while the app is busy getting itself out of trouble. */
  action?: { label: string; run: () => void | Promise<void> }
}

const reloadApp = () => {
  rememberReload()
  return openNewestVersion()
}

/** Only copies of what the server holds. Entries waiting to sync, and drafts, stay (see lib/cache). */
const clearCopiesAndReload = () => {
  clearDisposableFinancialCaches()
  return reloadApp()
}

/** A file could not be fetched, most often because a newer release has replaced it. */
function describeMissingFile(screen: boolean, update: 'checking' | 'ready' | 'none', onRetry: () => void): Message {
  if (update === 'checking' || (screen && update === 'ready')) {
    return {
      title: 'Updating FinancialApp',
      text: screen ? 'This takes a moment. Everything you saved is safe.' : 'This page opens right after.',
    }
  }
  if (update === 'ready') {
    return {
      title: 'Update ready',
      text: 'Save what you are typing, then reload to open this page.',
      action: { label: 'Reload', run: openNewestVersion },
    }
  }
  return {
    title: navigator.onLine ? (screen ? 'FinancialApp did not load' : 'This page did not load') : 'You are offline',
    text: navigator.onLine ? 'Check your connection, then try again.' : 'Reconnect, then try again. Everything you saved is safe.',
    // Chrome keeps a failed file in memory until the page reloads (see lib/lazyScreen). Offline, a
    // reload could leave the browser's own error page instead of the app.
    action: { label: 'Try again', run: () => navigator.onLine ? openNewestVersion() : onRetry() },
  }
}

function describeCrash(screen: boolean, retryFailed: boolean, reloaded: boolean, onRetry: () => void): Message {
  if (!screen && !retryFailed) {
    return {
      title: 'This page ran into a problem',
      text: 'Everything you saved is safe. The rest of the app still works.',
      action: { label: 'Try again', run: onRetry },
    }
  }
  // Without a connection there is nowhere to load them from.
  if (reloaded && navigator.onLine) {
    return {
      title: 'Still not working',
      text: 'Load fresh copies of your data from the server. Entries waiting to sync are kept.',
      action: { label: 'Load fresh copies', run: clearCopiesAndReload },
    }
  }
  return {
    title: 'Something went wrong',
    text: 'Everything you saved is safe. Reload to carry on.',
    action: { label: 'Reload', run: reloadApp },
  }
}

/** The error's own words, for whoever has to look into it. Long ones scroll inside their box. */
function ErrorDetails({ error }: { error: Error }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const details = `${error.name}: ${error.message}`

  async function copy() {
    const build = runningBuild().split('/').at(-1)
    await navigator.clipboard.writeText([details, window.location.pathname, build].filter(Boolean).join('\n'))
    setCopied(true)
  }

  return (
    <div className="mt-2 w-full">
      <Button
        variant="tertiary"
        size="sm"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="text-muted-foreground hover:text-foreground"
      >
        Details
        <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-(--duration-quick) ease-fluid', open && 'rotate-180')} />
      </Button>
      {open && (
        <div className="view-enter mt-1 rounded-control bg-inset text-left">
          <p
            role="region"
            aria-label="Error details"
            tabIndex={0}
            className="max-h-32 overflow-y-auto wrap-anywhere rounded-control px-3.5 pt-3 text-caption text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {details}
          </p>
          <div className="flex justify-end px-1 pb-0.5">
            <Button variant="tertiary" size="sm" className="text-caption" onClick={() => { void copy().catch(() => undefined) }}>
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}

/** What an ErrorBoundary shows: one calm message, one way on, and the technical part a tap away. */
export function ErrorView({ error, variant, retryFailed, onRetry }: ErrorViewProps) {
  const screen = variant === 'screen'
  const missingFile = isChunkLoadError(error)
  const [update, setUpdate] = useState<'checking' | 'ready' | 'none'>('checking')
  const [reloaded] = useState(reloadedJustNow)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let current = true
    if (missingFile) {
      void moveToNewestVersion(() => screen || !hasUnsavedWork()).then(result => {
        if (current && result !== 'opening') setUpdate(result)
      })
    } else if (screen) {
      void leaveForNewerVersion()
    }
    return () => { current = false }
  }, [missingFile, screen])

  const { title, text, action } = missingFile
    ? describeMissingFile(screen, update, onRetry)
    : describeCrash(screen, retryFailed, reloaded, onRetry)

  const runAction = async () => {
    if (!action) return
    setBusy(true)
    try {
      await action.run()
    } finally {
      setBusy(false)
    }
  }
  const controls = action && (
    <>
      <Button size={screen ? 'lg' : 'md'} className="w-full" loading={busy} onClick={() => { void runAction() }}>
        {action.label}
      </Button>
      <ErrorDetails error={error} />
    </>
  )

  if (!screen) {
    const Icon = missingFile && !navigator.onLine ? CloudOff : CircleAlert
    return (
      <Panel role="alert" variant="subtle" padding="none" className="flex flex-col items-center px-5 py-10 text-center sm:py-14">
        {action
          ? <span className="grid size-11 place-items-center rounded-full bg-card text-muted-foreground ring-1 ring-border/70 dark:bg-surface-3"><Icon aria-hidden="true" className="size-5" /></span>
          : <AppLogo animated className="size-11 rounded-xl" />}
        <h2 className="mt-4 text-section text-balance text-foreground">{title}</h2>
        <p className="mt-1.5 max-w-xs text-body text-balance text-muted-foreground">{text}</p>
        {controls && <div className="mt-6 flex w-full max-w-56 flex-col items-center">{controls}</div>}
      </Panel>
    )
  }

  return (
    <LaunchReady>
      {/* Equal rows above and below keep the message in place while the details open under it. */}
      <div
        role="alert"
        className="safe-screen-inset app-shell grid min-h-screen min-h-dvh grid-rows-[1fr_auto_1fr] justify-items-center text-center text-foreground [--safe-screen-block:1.5rem] [--safe-screen-inline:1.5rem]"
      >
        <div className="row-start-2 flex max-w-xs flex-col items-center">
          <AppLogo animated={!action} className="size-14 rounded-2xl" />
          <h1 className="mt-6 text-title text-balance">{title}</h1>
          <p className="mt-2 text-body text-balance text-muted-foreground">{text}</p>
        </div>
        <div className="row-start-3 w-full max-w-64 pt-7">{controls}</div>
      </div>
    </LaunchReady>
  )
}
