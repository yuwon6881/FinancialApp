import { useState } from 'react'
import { KeyRound } from 'lucide-react'
import { getErrorMessage } from '../../../lib/errors'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import type { TokenSummary } from './usePersonalApiTokens'

const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))

export function PersonalApiTokenList({ tokens, onRevoke }: {
  tokens: TokenSummary[]
  onRevoke: (id: string) => Promise<void>
}) {
  const [pending, setPending] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function revoke(id: string) {
    setBusy(true)
    setError('')
    try {
      await onRevoke(id)
      setPending(null)
    } catch (ex) {
      setError(getErrorMessage(ex, 'Could not revoke the token.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-label text-destructive">{error}</p>}
      <ul className="divide-y divide-border/60 rounded-control inset-group" aria-label="Active tokens">
        {tokens.map(token => (
          <li key={token.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3">
            <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted-foreground dark:bg-surface-3">
              <KeyRound className="size-4" />
            </span>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <strong className="min-w-0 break-words text-body font-semibold text-foreground">{token.name}</strong>
                <Badge tone={token.canAddInvestmentActivity ? 'accent' : 'neutral'}>
                  {token.canAddInvestmentActivity ? 'Can record investments' : 'Read only'}
                </Badge>
              </div>
              <p className="text-caption text-muted-foreground">
                {token.expiresAt ? 'Expires ' + dateLabel(token.expiresAt) : 'Never expires'}
                {' · '}
                {token.lastUsedAt ? 'Last used ' + dateLabel(token.lastUsedAt) : 'Not used yet'}
              </p>
            </div>
            {pending === token.id ? (
              <div className="flex flex-wrap justify-end gap-2 max-sm:w-full">
                <Button variant="secondary" size="sm" disabled={busy} onClick={() => setPending(null)}>Keep</Button>
                <Button variant="destructive" size="sm" disabled={busy} loading={busy} onClick={() => void revoke(token.id)} aria-label={'Confirm revoke ' + token.name}>
                  Revoke
                </Button>
              </div>
            ) : (
              <Button variant="secondary" size="sm" disabled={busy || pending !== null} onClick={() => setPending(token.id)} aria-label={'Revoke ' + token.name}>
                Revoke
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
