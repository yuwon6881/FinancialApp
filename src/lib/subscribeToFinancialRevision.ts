import { createRealtimeClient, QueryRefreshController, type SealedLiveQuery } from '@neon/realtime/client'
import { ApiError, apiFetch } from './api/client'

interface RevisionRow { revision: string }

export async function subscribeToFinancialRevision(
  url: string,
  signal: AbortSignal,
  onRevision: (revision: string) => void,
  onUnavailable: () => void,
  onInterrupted: () => void,
) {
  let failures = 0
  async function getCapability(): Promise<SealedLiveQuery<RevisionRow>> {
    try {
      const response = await apiFetch('/realtime-capability', { signal, cache: 'no-store' })
      if ([204, 403, 404, 429].includes(response.status)) onUnavailable()
      if (response.status !== 200) throw new Error('Realtime authorization unavailable')
      const capability = await response.json() as SealedLiveQuery<RevisionRow>
      failures = 0
      return capability
    } catch (error) {
      // apiFetch throws for 401 and 423 (and announces the lock); neither recovers by retrying.
      if (error instanceof ApiError && (error.status === 401 || error.status === 423)) onUnavailable()
      else if (!signal.aborted && ++failures >= 3) onUnavailable()
      throw error
    }
  }

  const query = await getCapability()
  if (signal.aborted) return

  const client = createRealtimeClient({ url })
  const subscription = client.subscribe(query)
  const refresh = new QueryRefreshController({
    query,
    subscription,
    refreshQuery: getCapability,
    renewSubscription: capability => subscription.renew(capability),
    onRefreshExhausted: onUnavailable,
  })
  const stopListening = subscription.onChange(({ status, data }) => {
    if (status === 'error') onUnavailable()
    else if (status === 'live' && data) onRevision(data[0]?.revision ?? '0')
    else if (status !== 'live') onInterrupted()
  })
  signal.addEventListener('abort', () => {
    refresh.stop()
    stopListening()
    subscription.unsubscribe()
    client.close()
  }, { once: true })
  refresh.start()
}
