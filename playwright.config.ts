import { defineConfig, devices } from '@playwright/test'

// Specs simulating Android Capacitor native bridges: only meaningful on a phone viewport.
const ANDROID_NATIVE_SPECS = ['**/permission-setup.spec.ts', '**/purchase-capture.spec.ts']
const DESKTOP_LIGHT_ONLY_SPECS = [
  '**/app-update.spec.ts',
  '**/cross-device-refresh.spec.ts',
  '**/investment-activity-filters.spec.ts',
]
// Behaviour that needs a real browser but does not vary with viewport or theme.
const MOBILE_LIGHT_ONLY_SPECS = [
  '**/keyboard.spec.ts',
  '**/loan-history.spec.ts',
  '**/transaction-suggestions.spec.ts',
  '**/variable-bills.spec.ts',
]
const MEDIUM_LIGHT_ONLY_SPECS = ['**/receipt-split.spec.ts']

// Specs that assert layout geometry, focus, or interaction mechanics rather than pixel
// snapshots or theme contrast. Skipping them on `-dark` projects eliminates hundreds of
// duplicate browser runs without losing any theme coverage (all snapshot and axe specs
// remain enabled on both light and dark projects).
const LIGHT_ONLY_SPECS = [
  '**/accounts-investment-worth.spec.ts',
  '**/ask-ai-startup.spec.ts',
  '**/chart-scrubbing.spec.ts',
  '**/cycle-summary.spec.ts',
  '**/document-currency.spec.ts',
  '**/first-load.spec.ts',
  '**/forecast.spec.ts',
  '**/investment-activity-filters.spec.ts',
  '**/investment-deposit-planner.spec.ts',
  '**/investment-history.spec.ts',
  '**/investment-settings.spec.ts',
  '**/investment-view-tabs.spec.ts',
  '**/ledger-highlight.spec.ts',
  '**/page-loading.spec.ts',
  '**/page-movement.spec.ts',
  '**/permission-setup.spec.ts',
  '**/personal-api-tokens.spec.ts',
  '**/pre-wake-actions.spec.ts',
  '**/purchase-capture.spec.ts',
  '**/receipt-split.spec.ts',
  '**/recurring-breakdown.spec.ts',
  '**/sheet-open-and-tabs.spec.ts',
  '**/sync-pending.spec.ts',
  '**/transaction-entry.spec.ts',
]

function testIgnoreFor(projectName: string): string[] {
  const ignored: string[] = []
  if (projectName.endsWith('-dark')) ignored.push(...LIGHT_ONLY_SPECS)
  if (projectName !== 'mobile-light') ignored.push(...ANDROID_NATIVE_SPECS, ...MOBILE_LIGHT_ONLY_SPECS)
  if (projectName !== 'desktop-light') ignored.push(...DESKTOP_LIGHT_ONLY_SPECS)
  if (projectName !== 'medium-light') ignored.push(...MEDIUM_LIGHT_ONLY_SPECS)
  return [...new Set(ignored)]
}

const projects = [
  { name: 'mobile-light', viewport: { width: 390, height: 844 }, colorScheme: 'light' as const },
  { name: 'mobile-dark', viewport: { width: 390, height: 844 }, colorScheme: 'dark' as const },
  { name: 'medium-light', viewport: { width: 768, height: 1024 }, colorScheme: 'light' as const },
  { name: 'medium-dark', viewport: { width: 768, height: 1024 }, colorScheme: 'dark' as const },
  { name: 'desktop-light', viewport: { width: 1440, height: 900 }, colorScheme: 'light' as const },
  { name: 'desktop-dark', viewport: { width: 1440, height: 900 }, colorScheme: 'dark' as const },
  { name: 'compact-320-light', viewport: { width: 320, height: 844 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
  { name: 'compact-keyboard-light', viewport: { width: 390, height: 500 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
  { name: 'medium-960-light', viewport: { width: 960, height: 900 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
  { name: 'laptop-1228-light', viewport: { width: 1228, height: 900 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
  { name: 'laptop-1366-light', viewport: { width: 1366, height: 900 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
  { name: 'expanded-1024-light', viewport: { width: 1024, height: 768 }, colorScheme: 'light' as const, testMatch: '**/responsive-contract.spec.ts' },
]

export default defineConfig({
  testDir: './tests/visual',
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 60_000,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-{projectName}{ext}',
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      // Baselines carry no platform suffix, so one PNG is compared against both the Windows
      // workstation render and the Linux CI render. Inter is self-hosted, so the glyphs are
      // identical, but Chromium rasterises them through DirectWrite on Windows and FreeType on
      // Linux, so every glyph edge lands a shade differently. That floor scales with how much text
      // a page holds: the two densest mobile routes (Recurring, Vault) measured ~1.2% and so failed
      // CI at the old 1% cap for rendering nobody had changed. 2% keeps that noise inside the
      // tolerance while staying far below any real layout move, which shifts whole rows.
      maxDiffPixelRatio: 0.02,
    },
  },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:4173',
    locale: 'en-MY',
    timezoneId: 'Asia/Kuala_Lumpur',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    // Use the full Chrome-for-Testing binary. The smaller headless-shell binary
    // is blocked by endpoint security on the Windows development workstation.
    channel: 'chromium',
  },
  projects: projects.map(project => ({
    name: project.name,
    ...('testMatch' in project ? { testMatch: project.testMatch } : { testIgnore: testIgnoreFor(project.name) }),
    use: {
      viewport: project.viewport,
      colorScheme: project.colorScheme,
      reducedMotion: 'reduce' as const,
      // Service workers stay blocked globally; the single SW registration test in
      // mobile-pwa.spec.ts opts in via `test.use({ serviceWorkers: 'allow' })`.
      ...(project.name.startsWith('mobile') || project.name.startsWith('compact') ? {
        hasTouch: true,
        isMobile: true,
      } : {}),
    },
  })),
  webServer: {
    command: 'node ./scripts/serve-dist.mjs',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
