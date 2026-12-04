import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '../ui/Button'

import { KeyRound } from 'lucide-react'
import { API_BASE_URL, jsonBody, request, requestVoid } from '../../lib/api/client'
import { Checkbox } from '../ui/Checkbox'
import { CustomSelect } from '../ui/CustomSelect'
import { DisclosurePanel } from '../ui/DisclosurePanel'
import { FormField } from '../ui/FormField'
import { Input } from '../ui/Input'

interface TokenSummary {
  id: string
  name: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  canAddInvestmentActivity: boolean
}
interface CreatedToken extends TokenSummary {
  secret: string
}
const tokenPath = '/personal-api-tokens'
const expiryOptions = [
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
  { value: '365', label: '1 year' },
  { value: 'never', label: 'No expiration' },
]
const dateLabel = (value: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value))

export function PersonalApiTokensSection({ hideSensitive }: { hideSensitive: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <DisclosurePanel title="Personal API tokens" icon={<KeyRound aria-hidden="true" />} open={open} onToggle={() => setOpen(value => !value)}>
      {open && !hideSensitive && <PersonalApiTokens />}
      {open && hideSensitive && <p className="text-muted-foreground">Show sensitive information to manage your tokens.</p>}
    </DisclosurePanel>
  )
}

function PersonalApiTokens() {
  const [tokens, setTokens] = useState<TokenSummary[] | null>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [name, setName] = useState('')
  const [expiry, setExpiry] = useState('90')
  const [password, setPassword] = useState('')
  const [canAddInvestmentActivity, setCanAddInvestmentActivity] = useState(false)
  const [created, setCreated] = useState<CreatedToken | null>(null)
  const [busy, setBusy] = useState(false)
  const [pendingRevoke, setPendingRevoke] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [specificationStatus, setSpecificationStatus] = useState('')
  const specificationPath = API_BASE_URL + '/personal-api/openapi.json'

  async function copySpecificationUrl() {
    try {
      await navigator.clipboard.writeText(new URL(specificationPath, window.location.href).href)
      setSpecificationStatus('Specification URL copied.')
    } catch {
      setSpecificationStatus('Open the specification and copy the URL from the address bar.')
    }
  }


  useEffect(() => {
    const controller = new AbortController()
    request<TokenSummary[]>(tokenPath, { signal: controller.signal, errorMessage: 'Could not load tokens.' })
      .then(list => { if (!controller.signal.aborted) setTokens(list) })
      .catch(() => { if (!controller.signal.aborted) setError('Could not load personal API tokens.') })
    return () => controller.abort()
  }, [loadAttempt])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    if (!name.trim() || !password) {
      setError('Enter a token name and your account password.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    const input = { name: name.trim(), expiresInDays: expiry === 'never' ? null : Number(expiry), canAddInvestmentActivity, password }
    try {
      const token = await request<CreatedToken>(tokenPath, { method: 'POST', ...jsonBody(input), errorMessage: 'Could not create the token.' })
      const { secret, ...summary } = token
      setTokens(current => [summary, ...(current ?? [])])
      setCreated({ ...summary, secret })
      setName('')
      setCanAddInvestmentActivity(false)
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Could not create the token.')
    } finally {
      setPassword('')
      setBusy(false)
    }
  }

  async function revoke(id: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const path = tokenPath + '/' + id
      await requestVoid(path, { method: 'DELETE', errorMessage: 'Could not revoke the token.' })
      setTokens(current => current?.filter(token => token.id !== id) ?? [])
      setCreated(current => current?.id === id ? null : current)
      setPendingRevoke(null)
      setNotice('Token revoked.')
    } catch (ex) {
      setError(ex instanceof Error ? ex.message : 'Could not revoke the token.')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!created) return
    try {
      await navigator.clipboard.writeText(created.secret)
      setNotice('Token copied.')
    } catch {
      setNotice('Select and copy the token from the field.')
    }
  }

  return (
    <div className="space-y-4">

      <p className="text-muted-foreground">Connect a personal agent to your financial reports and optionally let it record investment activity.</p>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <a className="inline-flex min-h-11 items-center text-accent-ink underline underline-offset-4 lg:min-h-9" href={specificationPath} target="_blank" rel="noreferrer">Agent API specification</a>
        <Button onClick={() => void copySpecificationUrl()}>Copy specification URL</Button>
      </div>
      {specificationStatus && <p role="status">{specificationStatus}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {tokens === null && !error && <p role="status">Loading tokens…</p>}
      {tokens === null && error && (
        <div className="flex justify-end">
          <Button onClick={() => { setError(''); setLoadAttempt(value => value + 1) }}>Retry</Button>
        </div>
      )}
      {tokens?.length === 0 && <p>No active tokens.</p>}
      {tokens && tokens.length > 0 && <ul className="divide-y divide-border" aria-label="Active tokens">
        {tokens.map(token => <li key={token.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div className="min-w-0 break-words">
            <strong>{token.name}</strong>
            <div className="text-label">{token.canAddInvestmentActivity ? 'Read and add investment activity' : 'Read only'}</div>
            <div className="text-label">{token.expiresAt ? 'Expires ' + dateLabel(token.expiresAt) : 'No expiration'} · {token.lastUsedAt ? 'Used ' + dateLabel(token.lastUsedAt) : 'Never used'}</div>
          </div>
          {pendingRevoke === token.id ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button disabled={busy} onClick={() => setPendingRevoke(null)}>Cancel</Button>
              <Button variant="destructive" disabled={busy} onClick={() => void revoke(token.id)} aria-label={'Confirm revoke ' + token.name}>Confirm revoke</Button>
            </div>
          ) : (
            <Button variant="destructive" disabled={busy || pendingRevoke !== null} onClick={() => setPendingRevoke(token.id)} aria-label={'Revoke ' + token.name}>Revoke</Button>
          )}
        </li>)}
      </ul>}
      {created ? (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <p>Copy this token into your agent’s credential store. It is only shown once.</p>
          <FormField label="New personal API token"><Input value={created.secret} readOnly spellCheck={false} onFocus={event => event.currentTarget.select()} /></FormField>
          <div className="flex flex-wrap justify-end gap-2">
            <Button onClick={() => { setCreated(null); setNotice('') }}>Done</Button>
            <Button variant="primary" onClick={() => void copy()}>Copy token</Button>
          </div>
        </div>
      ) : tokens !== null && (
        <form onSubmit={create} noValidate className="space-y-3">
          <FormField label="Token name" required>
            <Input value={name} onChange={event => setName(event.target.value)} maxLength={80} placeholder="Muse" required />
          </FormField>
          <FormField label="Expiration"><CustomSelect value={expiry} onChange={setExpiry} options={expiryOptions} /></FormField>
          <label className="flex min-h-11 items-center gap-3 lg:min-h-9">
            <Checkbox checked={canAddInvestmentActivity} onChange={event => setCanAddInvestmentActivity(event.target.checked)} />
            Allow adding investment activity
          </label>
          <FormField label="Account password" required>
            <Input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required />
          </FormField>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={busy}>Create token</Button>
          </div>
        </form>
      )}
    </div>
  )
}
