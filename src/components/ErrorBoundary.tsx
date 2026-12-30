import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react'
import { retryFailedScreens } from '../lib/lazyScreen'
import { ErrorView } from './ErrorView'

interface ErrorBoundaryProps {
  children: ReactNode
  /**
   * Changing this value resets the boundary (e.g. pass the active tab so a
   * per-view crash clears itself when the user navigates elsewhere).
   */
  resetKey?: unknown
  /** Whether to show the full-screen shell (root boundary) or an inline card. */
  variant?: 'screen' | 'inline'
}

interface ErrorBoundaryState {
  error: Error | null
  /** Bumped on every reset so the recovered subtree is re-keyed and fully remounts. */
  attempt: number
  /** True between a reset and the recovered subtree either mounting or crashing again. */
  retrying: boolean
  /** Consecutive resets that crashed again before the subtree could mount. */
  failedRetries: number
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null, attempt: 0, retrying: false, failedRetries: 0 }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { error }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    // Auto-recover when the reset key changes (e.g. tab navigation).
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.reset()
      return
    }
    // The recovered subtree committed without throwing, so the retry worked and the
    // escalation copy must go away. A crash during that render never reaches here —
    // it re-renders the boundary into its fallback and lands in componentDidCatch.
    if (!this.state.error && this.state.retrying) {
      this.setState({ retrying: false, failedRetries: 0 })
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep a breadcrumb for debugging without crashing the app.
    console.error('[ErrorBoundary]', error, info.componentStack)

    // A crash while retrying means the same fallback is about to be re-rendered
    // unchanged, so "Try again" looks like a dead button. Count it, and let the
    // view offer the next way out instead.
    if (this.state.retrying) {
      this.setState(state => ({ retrying: false, failedRetries: state.failedRetries + 1 }))
    }
  }

  // Clear the error AND bump `attempt`, which re-keys the recovered subtree below
  // so it fully unmounts/remounts. Nulling the error alone re-renders the same
  // element instances, so any crash driven by stale component state would rethrow
  // on the very next render and "Try again" would appear to do nothing. A screen whose
  // file never arrived keeps that failure too, so it has to be told to fetch it again.
  reset = () => {
    retryFailedScreens()
    this.setState(state => ({ error: null, attempt: state.attempt + 1, retrying: true }))
  }

  render() {
    const { error, attempt, failedRetries } = this.state
    if (!error) return <Fragment key={attempt}>{this.props.children}</Fragment>
    return (
      <ErrorView
        // A retry that fails again starts the view over: it has to look for a newer version again.
        key={attempt}
        error={error}
        variant={this.props.variant ?? 'screen'}
        retryFailed={failedRetries > 0}
        onRetry={this.reset}
      />
    )
  }
}
