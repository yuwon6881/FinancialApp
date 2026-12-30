import { Suspense, useEffect, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { lazyScreen } from '../../lib/lazyScreen'
import { DisclosurePanel } from '../ui/DisclosurePanel'
import { PersonalApiTokensMissing } from './personalApiTokens/PersonalApiTokensMissing'
import { usePersonalApiTokens } from './personalApiTokens/usePersonalApiTokens'

const PersonalApiTokensBody = lazyScreen(
  () => import('./personalApiTokens/PersonalApiTokensBody').then(m => ({ default: m.PersonalApiTokensBody })),
  PersonalApiTokensMissing,
)

export function PersonalApiTokensSection({ hideSensitive }: { hideSensitive: boolean }) {
  const [open, setOpen] = useState(false)
  // Held above the disclosure so closing and reopening it keeps the list and a just-created token.
  const tokens = usePersonalApiTokens()
  const { dismissCreated } = tokens

  // A new token's secret must not stay on screen, even collapsed, once sensitive values are hidden.
  useEffect(() => {
    if (hideSensitive) dismissCreated()
  }, [hideSensitive, dismissCreated])

  const status = tokens.loadFailed ? 'Unavailable' : tokens.tokens === null ? null : tokens.tokens.length

  return (
    <DisclosurePanel
      title="Personal API tokens"
      icon={<KeyRound aria-hidden="true" />}
      status={status === null ? undefined : <span className="text-muted-foreground tabular-nums">{status}</span>}
      open={open}
      onToggle={() => setOpen(value => !value)}
    >
      {hideSensitive ? (
        <p className="text-muted-foreground">Show sensitive information to manage your tokens.</p>
      ) : open && (
        <Suspense fallback={<p role="status" className="text-label text-muted-foreground">Loading tokens…</p>}>
          <PersonalApiTokensBody {...tokens} />
        </Suspense>
      )}
    </DisclosurePanel>
  )
}
