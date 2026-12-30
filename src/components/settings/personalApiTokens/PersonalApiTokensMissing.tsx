import { useEffect, useState } from 'react'
import { moveToNewestVersion, openNewestVersion } from '../../../lib/appUpdate'
import { hasUnsavedWork } from '../../../lib/pageIdle'
import { Button } from '../../ui/Button'

/** Stands in for the token list when its file could not be fetched. */
export function PersonalApiTokensMissing() {
  const [update, setUpdate] = useState<'checking' | 'ready' | 'none'>('checking')
  useEffect(() => {
    let current = true
    if (navigator.onLine) {
      void moveToNewestVersion(() => !hasUnsavedWork()).then(result => {
        if (current && result !== 'opening') setUpdate(result)
      })
    }
    return () => { current = false }
  }, [])

  if (!navigator.onLine) {
    return (
      <p role="status" className="text-label text-muted-foreground">
        Managing tokens needs an internet connection.
      </p>
    )
  }
  if (update === 'checking') return <p role="status" className="text-label text-muted-foreground">Loading tokens…</p>
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="text-label text-muted-foreground">
        {update === 'ready' ? 'Reload to manage your tokens.' : 'Your tokens did not load. Check your connection, then reload.'}
      </p>
      <Button size="sm" variant="secondary" onClick={() => { void openNewestVersion() }}>
        Reload
      </Button>
    </div>
  )
}
