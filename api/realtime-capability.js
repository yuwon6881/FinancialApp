import { createRealtime, rawSql } from '@neon/realtime/server'

const identityUrl = 'https://financialapp-api-i47taxhzba-as.a.run.app/api/realtime/identity'
const responseHeaders = { 'Cache-Control': 'private, no-store' }

export default {
  async fetch(request) {
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { ...responseHeaders, Allow: 'GET' } })
    }

    const secret = process.env.NEON_REALTIME_SECRET
    const db = process.env.NEON_REALTIME_DATABASE
    if (!secret || !db) return new Response(null, { status: 204, headers: responseHeaders })

    const sessionCookie = request.headers.get('Cookie')?.match(/(?:^|;\s*)(auth_token=[^;]+)/)?.[1]
    if (!sessionCookie) return new Response(null, { status: 401, headers: responseHeaders })

    try {
      const identity = await fetch(identityUrl, {
        headers: { Cookie: sessionCookie },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      })
      if ([401, 423, 429].includes(identity.status)) {
        const retryAfter = identity.headers.get('Retry-After')
        return new Response(null, {
          status: identity.status,
          headers: retryAfter ? { ...responseHeaders, 'Retry-After': retryAfter } : responseHeaders,
        })
      }
      if (!identity.ok) return new Response(null, { status: 503, headers: responseHeaders })
      const { userId } = await identity.json()
      if (typeof userId !== 'string' || !userId) return new Response(null, { status: 503, headers: responseHeaders })

      const realtime = createRealtime({ secret, db })
      const query = rawSql('SELECT "Revision"::text AS revision FROM public."FinancialDataRevisions" WHERE "UserId" = $1', [userId])
      return Response.json(await realtime.seal({ query }), { headers: responseHeaders })
    } catch {
      return new Response(null, { status: 503, headers: responseHeaders })
    }
  },
}
