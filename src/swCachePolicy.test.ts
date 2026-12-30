import { afterEach, expect, it, vi } from 'vitest'
import { cacheWillUpdate, fetchDidSucceed } from './swCachePolicy'

const answer = (body: string, status: number, type: string) => new Response(body, { status, headers: { 'content-type': type } })
const request = new Request('https://app.test/assets/AiAssistantPanel-one.js')

afterEach(() => { vi.unstubAllGlobals() })

it('stores files only, never a missing one or the app page answered in its place', async () => {
  const file = answer('export {}', 200, 'text/javascript')
  expect(await cacheWillUpdate({ response: file })).toBe(file)
  expect(await cacheWillUpdate({ response: answer('NOT_FOUND', 404, 'text/plain') })).toBeNull()
  expect(await cacheWillUpdate({ response: answer('<!doctype html>', 200, 'text/html; charset=utf-8') })).toBeNull()
})

it('asks past the browser cache when a file was not found, and only then', async () => {
  const file = answer('export {}', 200, 'text/javascript')
  const fetch = vi.fn().mockResolvedValue(file)
  vi.stubGlobal('fetch', fetch)

  expect(await fetchDidSucceed({ request, response: file })).toBe(file)
  expect(fetch).not.toHaveBeenCalled()
  expect(await fetchDidSucceed({ request, response: answer('NOT_FOUND', 404, 'text/plain') })).toBe(file)
  expect(fetch).toHaveBeenCalledWith(request.url, { cache: 'reload' })
})
