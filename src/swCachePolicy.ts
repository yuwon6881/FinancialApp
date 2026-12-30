/**
 * A missing hashed asset must never poison the runtime cache with the SPA shell.
 * Workbox calls this predicate before writing a network response to app-assets.
 */
export async function cacheWillUpdate({ response }: { response: Response }): Promise<Response | null> {
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('text/html')) return null
  return response.status === 200 ? response : null
}

/**
 * The host marks every answer under /assets as good for a year, a "not found" included. Asking once
 * more, past the browser's own cache, finds a file that is back after a release was rolled back.
 */
export async function fetchDidSucceed({ request, response }: { request: Request; response: Response }): Promise<Response> {
  return response.status === 404 ? fetch(request.url, { cache: 'reload' }) : response
}
