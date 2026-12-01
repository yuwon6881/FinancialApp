import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'))
const rules = Array.isArray(vercel.headers) ? vercel.headers : []
const shellRule = rules.find(rule => rule.source === '/(.*)')
const assetRule = rules.find(rule => rule.source === '/assets/:path*')
if (!shellRule || !assetRule) throw new Error('Vercel shell and hashed-asset header rules are required.')

const headers = new Map(shellRule.headers.map(header => [header.key.toLowerCase(), header.value]))
const required = new Map([
  ['strict-transport-security', 'max-age=31536000; includeSubDomains'],
  ['x-content-type-options', 'nosniff'],
  ['referrer-policy', 'no-referrer'],
  ['x-frame-options', 'DENY'],
])
for (const [name, expected] of required) {
  if (headers.get(name) !== expected) throw new Error(`${name} must be ${expected}.`)
}

const csp = headers.get('content-security-policy') ?? ''
const realtimeOrigin = process.env.VITE_NEON_REALTIME_URL
  ? new URL(process.env.VITE_NEON_REALTIME_URL).origin
  : null
const connectSources = policy => policy.split(';').map(value => value.trim())
  .find(value => value.startsWith('connect-src '))?.split(/\s+/).slice(1) ?? []
if (realtimeOrigin && !connectSources(csp).includes(realtimeOrigin)) {
  throw new Error('HTTP CSP must allow the configured Neon Realtime origin.')
}
for (const directive of [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  'https://firebaseinstallations.googleapis.com',
  'https://fcmregistrations.googleapis.com',
  'https://fcm.googleapis.com',
]) {
  if (!csp.includes(directive)) throw new Error(`HTTP CSP is missing ${directive}.`)
}

const permissions = headers.get('permissions-policy') ?? ''
if (permissions.includes('attribution-reporting')) {
  throw new Error('Permissions-Policy must not advertise unsupported attribution-reporting.')
}
for (const policy of ['camera=(self)', 'clipboard-write=(self)', 'geolocation=()', 'microphone=()', 'payment=()']) {
  if (!permissions.includes(policy)) throw new Error(`Permissions-Policy is missing ${policy}.`)
}

const assetCache = new Map(assetRule.headers.map(header => [header.key.toLowerCase(), header.value]))
if (assetCache.get('cache-control') !== 'public, max-age=31536000, immutable') {
  throw new Error('Hashed assets must retain their immutable cache policy.')
}

const indexHtml = readFileSync(join('dist', 'index.html'), 'utf8')
const metaTag = indexHtml.match(/<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/i)?.[0] ?? ''
const encodedMetaContent = metaTag.match(/\bcontent="([^"]*)"/i)?.[1]
  ?? metaTag.match(/\bcontent='([^']*)'/i)?.[1]
  ?? ''
// Vite serializes apostrophes in injected HTML attributes as numeric entities. Validate the
// browser-equivalent policy value instead of mistaking correct escaping for a missing directive.
const metaContent = encodedMetaContent
  .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
  .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
  .replaceAll('&apos;', "'")
  .replaceAll('&quot;', '"')
  .replaceAll('&amp;', '&')
if (!metaContent.includes("default-src 'self'")) {
  throw new Error('The built Capacitor/web shell must retain its generated meta CSP.')
}
if (realtimeOrigin && !connectSources(metaContent).includes(realtimeOrigin)) {
  throw new Error('The built web shell must allow the configured Neon Realtime origin.')
}
const workerSources = policy => policy.split(';').map(value => value.trim())
  .find(value => value.startsWith('worker-src '))
if (workerSources(csp) !== "worker-src 'self'" || workerSources(metaContent) !== workerSources(csp)) {
  throw new Error('The HTTP and built-shell policies must both restrict workers to the app origin.')
}
const assetNames = readdirSync(join('dist', 'assets'))
if (!assetNames.some(name => /^index-[A-Za-z0-9_-]+\.js$/.test(name))) {
  throw new Error('The production build did not produce a hashed application script.')
}

console.log('Web security-header and built-shell contract passed.')
