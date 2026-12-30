import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('service worker update lifecycle', () => {
  it('lets an existing document keep its matching worker and precache', () => {
    const source = readFileSync(new URL('./sw.ts', import.meta.url), 'utf8')

    expect(source).not.toContain('clientsClaim(')
    expect(source).toContain('cleanupOutdatedCaches()')
    expect(source).toContain("event.data?.type === 'SKIP_WAITING'")
    expect(source).toContain("type: 'PWA_SW_ACTIVATED'")
  })

  it('keeps the replaced files before the install drops them, for pages still open on them', () => {
    const source = readFileSync(new URL('./sw.ts', import.meta.url), 'utf8')

    expect(source.indexOf('await keepReplacedFiles()')).toBeGreaterThan(-1)
    expect(source.indexOf('await keepReplacedFiles()')).toBeLessThan(source.indexOf('await precache.activate(event)'))
  })

  it('loads every on-demand screen through lazyScreen, so a missing file never takes the app down', () => {
    const sources = readdirSync(new URL('.', import.meta.url), { recursive: true, encoding: 'utf8' })
      .filter(file => /\.tsx?$/.test(file) && !/\.test\./.test(file))
    // The specimen is a test page, and the other two exist in the Android and iOS apps alone, which
    // carry all their files with them.
    const plain = sources
      .filter(file => /(?:[^.\w]|React\.)lazy\(/.test(readFileSync(new URL(file, import.meta.url), 'utf8')))
      .map(file => file.replaceAll('\\', '/')).sort()
    expect(plain).toEqual(['app/AuthenticatedView.tsx', 'app/PermissionSetupBoundary.tsx', 'app/PurchaseCaptureBoundary.tsx'])
  })

  it('uses an explicit update prompt instead of the plugin automatic reload mode', () => {
    const config = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')

    expect(config).toContain("registerType: 'prompt'")
    expect(config).toContain('injectRegister: false')
  })
})
