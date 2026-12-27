import { useCallback, useEffect, useState } from 'react'
import { jsonBody, request, requestVoid } from '../../../lib/api/client'
import { getStatus } from '../../../lib/errors'

export interface TokenSummary {
  id: string
  name: string
  createdAt: string
  expiresAt: string | null
  lastUsedAt: string | null
  canAddInvestmentActivity: boolean
}

export interface CreatedToken extends TokenSummary {
  secret: string
}

export interface NewTokenInput {
  name: string
  expiresInDays: number | null
  canAddInvestmentActivity: boolean
}

const tokenPath = '/personal-api-tokens'

/**
 * Token list state for the Security panel. It lives above the disclosure so collapsing the panel
 * keeps the list, and a token just created stays on screen until the user dismisses it.
 */
export function usePersonalApiTokens() {
  const [tokens, setTokens] = useState<TokenSummary[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [created, setCreated] = useState<CreatedToken | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    request<TokenSummary[]>(tokenPath, { signal: controller.signal, errorMessage: 'Could not load tokens.' })
      .then(list => { if (!controller.signal.aborted) { setTokens(list); setLoadFailed(false) } })
      .catch(() => { if (!controller.signal.aborted) setLoadFailed(true) })
    return () => controller.abort()
  }, [loadAttempt])

  const retry = useCallback(() => {
    setLoadFailed(false)
    setLoadAttempt(value => value + 1)
  }, [])

  // Throws so the password sheet can show the server's reason (wrong password, duplicate name).
  const create = useCallback(async (input: NewTokenInput, password: string) => {
    const token = await request<CreatedToken>(tokenPath, {
      method: 'POST',
      ...jsonBody({ ...input, password }),
      errorMessage: 'Could not create the token.',
    })
    const { secret, ...summary } = token
    setTokens(current => [summary, ...(current ?? [])])
    setCreated({ ...summary, secret })
  }, [])

  const revoke = useCallback(async (id: string) => {
    await requestVoid(tokenPath + '/' + id, { method: 'DELETE', errorMessage: 'Could not revoke the token.' })
      // Already revoked, on another device or by a request whose answer was lost: that is the result.
      .catch(error => { if (getStatus(error) !== 404) throw error })
    setTokens(current => current?.filter(token => token.id !== id) ?? [])
    setCreated(current => current?.id === id ? null : current)
  }, [])

  const dismissCreated = useCallback(() => setCreated(null), [])

  return { tokens, loadFailed, retry, created, create, revoke, dismissCreated }
}
