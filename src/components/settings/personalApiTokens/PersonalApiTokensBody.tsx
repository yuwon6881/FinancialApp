import { useState } from 'react'
import { CircleCheck, Plus } from 'lucide-react'
import { API_BASE_URL } from '../../../lib/api/client'
import { AlertBanner } from '../../ui/AlertBanner'
import { Button } from '../../ui/Button'
import { CopyValueField } from './CopyValueField'
import { PersonalApiTokenForm } from './PersonalApiTokenForm'
import { PersonalApiTokenList } from './PersonalApiTokenList'
import type { CreatedToken, NewTokenInput, TokenSummary } from './usePersonalApiTokens'

const specificationUrl = () => new URL(API_BASE_URL + '/personal-api/openapi.json', window.location.href).href

/** The opened panel: loaded on demand so Settings does not carry it until someone looks. */
export function PersonalApiTokensBody({ tokens, loadFailed, retry, created, create, revoke, dismissCreated }: {
  tokens: TokenSummary[] | null
  loadFailed: boolean
  retry: () => void
  created: CreatedToken | null
  create: (input: NewTokenInput, password: string) => Promise<void>
  revoke: (id: string) => Promise<void>
  dismissCreated: () => void
}) {
  const [composing, setComposing] = useState(false)
  const showForm = tokens !== null && !created && (composing || tokens.length === 0)

  return (
    <>
      <p className="text-body text-muted-foreground">
        Let your own AI agent read your financial reports, and optionally record investment activity for you.
      </p>
      {loadFailed && (
        <AlertBanner variant="error">
          <p>We could not load your tokens. Check your connection and try again.</p>
          <div className="mt-2 flex justify-end">
            <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>
          </div>
        </AlertBanner>
      )}
      {tokens === null && !loadFailed && <p role="status" className="text-label text-muted-foreground">Loading tokens…</p>}
      {created && <CreatedTokenCard token={created} onDone={() => { dismissCreated(); setComposing(false) }} />}
      {tokens && tokens.length > 0 && <PersonalApiTokenList tokens={tokens} onRevoke={revoke} />}
      {showForm && (
        <PersonalApiTokenForm
          onCreate={create}
          onCancel={tokens.length > 0 ? () => setComposing(false) : undefined}
        />
      )}
      {tokens && tokens.length > 0 && !showForm && !created && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => setComposing(true)}>
            <Plus aria-hidden="true" className="size-4" /> New token
          </Button>
        </div>
      )}
    </>
  )
}

function CreatedTokenCard({ token, onDone }: { token: CreatedToken; onDone: () => void }) {
  return (
    <section aria-labelledby="created-token-title" className="space-y-4 rounded-control inset-group p-4">
      <div className="flex items-start gap-3">
        <CircleCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-positive" />
        <div className="min-w-0 space-y-1">
          <h4 id="created-token-title" className="text-body font-semibold text-foreground">“{token.name}” is ready</h4>
          <p className="text-label text-muted-foreground">
            Copy the token now. It is shown only once; if you lose it, revoke it and create another.
          </p>
        </div>
      </div>
      <CopyValueField label="Token" value={token.secret} hint="Store it in your agent’s credential settings." />
      <CopyValueField label="API specification link" value={specificationUrl()} hint="Agents that build a connector from a specification read it from here." />
      <div className="flex justify-end">
        <Button variant="primary" onClick={onDone}>Done</Button>
      </div>
    </section>
  )
}
