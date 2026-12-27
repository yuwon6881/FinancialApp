import { defineConfig, loadEnv, type Plugin } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from "@tailwindcss/vite"
import fs from "node:fs"
import path from "path"
import { VitePWA } from 'vite-plugin-pwa'
import { visualizer } from 'rollup-plugin-visualizer'
import { configDefaults } from 'vitest/config'

// `.test.ts` suites that need browser globals (localStorage, window, matchMedia, DOM APIs). Component
// (`.test.tsx`) and hook (`use*.test.ts`) suites get them already; anything missing here fails with
// "window is not defined".
const DOM_TS_TESTS = [
  'src/app/pageSkeletonUtils.test.ts',
  'src/components/investments/forecast/forecastWorkerContract.test.ts',
  'src/components/nav/navModel.test.ts',
  'src/lib/api.test.ts',
  'src/lib/api/*.test.ts',
  'src/lib/appLocation.test.ts',
  'src/lib/auth/tokenStore.test.ts',
  'src/lib/breakpoints.test.ts',
  'src/lib/cache.test.ts',
  'src/lib/deviceUnlockRegistration.test.ts',
  'src/lib/draftTransactionDocuments.test.ts',
  'src/lib/errors.test.ts',
  'src/lib/forecastScenario.test.ts',
  'src/lib/imageCompression.test.ts',
  'src/lib/ledgerTransactionTarget.test.ts',
  'src/lib/mobilePwaDeviceGate.test.ts',
  'src/lib/mobilePwaDeviceGateEligibility.test.ts',
  'src/lib/motionPreference.test.ts',
  'src/lib/native/*.test.ts',
  'src/lib/outbox.test.ts',
  'src/lib/pageIdle.test.ts',
  'src/lib/push/*.test.ts',
  'src/lib/scanJobIds.test.ts',
  'src/lib/scrollLock.test.ts',
  'src/lib/serverWakeRetry.test.ts',
  'src/lib/sheetMotion.test.ts',
]

// Node suites that replace modules, found from their source so a new one cannot be forgotten.
const isDomTest = (file: string) => /(?:^|\/)use[^/]*\.test\.ts$/.test(file)
  || DOM_TS_TESTS.some(pattern => new RegExp(`^${pattern.replaceAll('.', '\\.').replaceAll('*', '[^/]*')}$`).test(file))
const MOCKING_NODE_TESTS = fs.readdirSync(path.join(import.meta.dirname, 'src'), { recursive: true, encoding: 'utf8' })
  .map(file => `src/${file.replaceAll('\\', '/')}`)
  .filter(file => file.endsWith('.test.ts') && !file.endsWith('.integration.test.ts') && !isDomTest(file))
  .filter(file => /\bvi\.(?:mock|doMock|resetModules)\(/.test(fs.readFileSync(path.join(import.meta.dirname, file), 'utf8')))

// Inject a Content-Security-Policy <meta> at build time. This is defense-in-depth for both
// cookie-authenticated web clients and native clients using a secure-storage bearer token:
// `connect-src` restricts where script can send data and `script-src 'self'`
// (no 'unsafe-inline') stops injected inline script from running in the first place.
//
// connect-src is derived from the SAME VITE_API_URL the app uses (client.ts), so the policy
// can never be stricter than the real API origin and break requests. A meta tag (vs an HTTP
// header) is also Capacitor's recommended CSP delivery — the native bridge is evaluated
// outside page CSP, so this won't break the Android app. Build-only so it never interferes
// with the dev server / HMR websocket.
function cspMetaPlugin(apiUrl: string | undefined, realtimeUrl: string | undefined): Plugin {
  return {
    name: 'inject-csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      let apiOrigin = ''
      let realtimeOrigin = ''
      try {
        if (apiUrl && /^https?:\/\//i.test(apiUrl)) apiOrigin = new URL(apiUrl).origin
      } catch { /* malformed VITE_API_URL -> treat API as same-origin */ }
      try {
        if (realtimeUrl && /^wss:\/\//i.test(realtimeUrl)) realtimeOrigin = new URL(realtimeUrl).origin
      } catch { /* Invalid Realtime configuration leaves the fallback available. */ }
      const connectSrc = [
        "'self'",
        apiOrigin,
        realtimeOrigin,
        'https://firebaseinstallations.googleapis.com',
        'https://fcmregistrations.googleapis.com',
        'https://fcm.googleapis.com',
      ].filter(Boolean).join(' ')
      const csp = [
        "default-src 'self'",
        "script-src 'self'",
        // 'unsafe-inline' covers the inline splash <style> + Radix/Tailwind inline styles.
        // Geist is self-hosted (fontsource), so no Google Fonts hosts are needed.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        `connect-src ${connectSrc}`,
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')
      return {
        html,
        tags: [{
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: csp },
          injectTo: 'head-prepend',
        }],
      }
    },
  }
}

// Capacitor plugins whose every import sits behind a native-platform check, plus the
// implementation half of secure storage, whose index the auth layer imports eagerly. The PWA never
// runs any of this. `@capacitor/app` and `@capacitor/haptics` are left out: the browser build uses
// both through their web implementations.
const NATIVE_ONLY_PLUGIN = new RegExp([
  '@capacitor/(?:browser|camera|filesystem|keyboard|push-notifications|share|status-bar|synapse)/',
  '@capacitor-community/fcm/',
  '@capgo/capacitor-passkey/',
  '@aparajita/capacitor-biometric-auth/',
  '@aparajita/capacitor-secure-storage/dist/esm/(?:base|native|web)\\.',
].map(name => `/node_modules/${name}`).join('|'))

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isNativeBuild = mode === 'native'
  const isTest = mode === 'test'
  return {
  plugins: [
    // The React Compiler auto-memoizes components and hooks at build time. Only
    // LedgerRows was hand-memoized, so on a phone a single context tick re-rendered
    // most of the tree; memoizing ~60 components by hand would have been both a large
    // diff and a thing to keep correct forever. The compiler bails out of anything it
    // cannot prove safe rather than miscompiling it, so the deliberately-disabled
    // exhaustive-deps/set-state-in-effect rules in this repo are not a blocker.
    // plugin-react v6 transforms with oxc, so the compiler is wired in as a rolldown
    // Babel preset rather than through a `babel` option. The preset carries its own
    // filter (only files containing a capitalised identifier or `use`) so plain modules
    // never pay the Babel pass. Skip the compiler, Tailwind CSS, CSP meta injection,
    // and PWA manifest/SW build plugins during Vitest runs — production builds still
    // run them and `npm run lint` still reports React Compiler bail-out diagnostics.
    react(),
    ...(!isTest ? [
      babel({ presets: [reactCompilerPreset({ target: '19' })] }),
      tailwindcss(),
      cspMetaPlugin(env.VITE_API_URL, isNativeBuild ? undefined : env.VITE_NEON_REALTIME_URL),
      ...(!isNativeBuild ? [VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // Let an open app finish its current work before a new worker takes over. No in-app update
      // prompt is shown; the new worker activates when the running app is naturally closed.
      injectRegister: false,
      registerType: 'prompt',
      includeManifestIcons: false,
      manifest: {
        // Chromium renders `name` under its generated Android splash icon.
        // Keep the required field non-empty but visually blank; `short_name`
        // remains the readable launcher/install label.
        name: '\u200B',
        short_name: 'FinancialApp',
        description: 'Double-entry safe ledger system and financial planning app.',
        id: '/',
        scope: '/',
        start_url: '/',
        // Keep Android's navigation controls immediately available instead of
        // requiring an initial swipe to reveal them from fullscreen mode.
        display: 'standalone',
        // Android uses this fixed value behind its generated install splash.
        background_color: '#090b11',
        // Read when the WebAPK is installed and then used for Android's system
        // bars, so it has to be the dark surface rather than the light one --
        // Chromium does not apply the document's live theme-color updates there.
        // Matches the static fallback in index.html. Changing it needs a reinstall
        // (or Chrome's periodic WebAPK update) before installed devices pick it up.
        theme_color: '#090b11',
        orientation: 'portrait-primary',
        shortcuts: [
          {
            name: 'Add transaction',
            short_name: 'Add transaction',
            description: 'Open a new transaction form.',
            url: '/?pwaAction=add-transaction',
            icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Scan receipt',
            short_name: 'Scan receipt',
            description: 'Open receipt capture from the transaction form.',
            url: '/?pwaAction=scan-receipt',
            icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Upcoming bills',
            short_name: 'Upcoming bills',
            description: 'View scheduled and upcoming bills.',
            url: '/?pwaAction=upcoming-bills',
            icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
        icons: [
          {
            src: '/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: '/icon-192-maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable'
          },
          {
            src: '/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ]
      },
      injectManifest: {
        rollupFormat: 'iife',
        // Precache only the latin Geist subset for offline first paint; the other
        // unicode-range subsets are never requested for this app's English UI.
        globPatterns: ['**/*.{js,css,html,ico,png,svg}', '**/geist-latin-wght-normal-*.woff2'],
        // Browser-only design specimen: it is a visual-test surface, not an offline app route.
        // pdfjs-dist renders a vault document fetched from object storage, so the preview can
        // never work offline regardless; precaching 417 kB of renderer for it buys nothing. It
        // stays a lazy import in PdfDocumentPreview and is fetched on demand when online.
        // Neon Realtime needs a network connection. Import it on demand after launch.
        // Firebase Web Push (FCM) also requires a live network and is dynamically imported on demand.
        // The native plugins never run in a browser, so installing them cost every PWA ~45 kB.
        // PurchaseCaptureBridge and PermissionSetupHost are the same: both sit behind a native-platform check.
        // The other five carry out Vault steps that need the server to do anything at all: uploading, sending
        // files that waited for a connection, moving a selection, clearing out an old year.
        // qrcode is only dynamically imported during online 2FA setup alongside api.setupTotp.
        globIgnores: ['**/UiSpecimen-*.js', '**/pdf-*.js', '**/financial-realtime-*.js', '**/firebase-push-*.js', '**/native-plugins-*.js', '**/qrcode-*.js',
          '**/stagedDocumentUpload-*.js', '**/stagedDocumentRetry-*.js', '**/DocumentUploadSheet-*.js', '**/DocumentMoveSheet-*.js', '**/ExpiredYearDeleteModal-*.js',
          '**/PurchaseCaptureBridge-*.js', '**/PermissionSetupHost-*.js'],
      }
    })] : []),
    ] : []),
    // Opt-in bundle breakdown: ANALYZE=1 npm run build -> stats.html (not emitted otherwise).
    ...(process.env.ANALYZE ? [visualizer({ filename: 'stats.html', gzipSize: true, brotliSize: true })] : [])
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      ...(isNativeBuild || isTest ? {
        // PWA registration is disabled in native and unit-test modes, but its dynamic import
        // still has to resolve during bundling/loading. The stub is never called by
        // OfflineSupportRuntime (and tests mocking `virtual:pwa-register` override this alias).
        "virtual:pwa-register": path.resolve(import.meta.dirname, "./src/lib/pwaRegisterNative.ts"),
      } : {}),
      // Framer Motion's feature bundle, addressed directly so LazyMotion can actually
      // code-split it (see src/lib/motionFeatures.ts for the full reasoning). The package's
      // "exports" map only publishes the barrel, so a bare deep import fails to resolve;
      // an alias to the real file bypasses that. Fragile across framer-motion upgrades by
      // nature, which is why motionFeatures.test.ts asserts the module still resolves and
      // still looks like a feature bundle.
      "framer-motion-features": path.resolve(
        import.meta.dirname,
        "./node_modules/framer-motion/dist/es/render/dom/features-max.mjs",
      ),
    },
  },
  test: {
    exclude: [...configDefaults.exclude, 'tests/visual/**'],
    // Keep the custom bundled jsdom environment at top-level so Vitest resolves it
    // outside SSR dep optimization; the `node` project overrides this to `'node'`.
    environment: './src/test/bundledDomEnvironment.ts',
    globals: true,
    // The endpoint scanner makes packages with thousands of modules (especially
    // lucide-react, MSW, and Framer Motion) very slow when Node loads them file by
    // file in each worker. Pre-bundle those stable test dependencies once into
    // Vitest's cache, then workers load the optimized output on later runs.
    deps: {
      optimizer: {
        ssr: {
          enabled: true,
          exclude: ['vitest', 'vitest/runtime'],
          include: [
            '@testing-library/dom',
            '@testing-library/react',
            'framer-motion',
            'lucide-react',
            'msw',
            'msw/node',
            'react-dom',
          ],
        },
      },
    },
    // Endpoint-security file scanning makes cold in-test dynamic imports slow on
    // some dev machines; the default 5s test timeout produces flaky timeouts there.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    // Avoid starving integration tests when every worker imports the app shell
    // and its optimized dependency graph at the same time. Worker threads avoid
    // spawning full OS processes (especially costly under Windows file scanning).
    pool: 'threads',
    maxWorkers: 4,
    // Pin the API base URL so MSW handlers can match a stable absolute origin
    // (otherwise client.ts falls back to the relative '/api').
    env: {
      VITE_API_URL: 'http://localhost/api',
    },
    // Split into projects so pure-logic/parity tests skip jsdom & MSW entirely,
    // DOM/component tests skip MSW, and only true MSW integration suites load MSW.
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          isolate: false,
          setupFiles: [],
          include: ['src/**/*.test.ts'],
          exclude: [
            ...configDefaults.exclude,
            'tests/visual/**',
            'src/test/integration/**/*.integration.test.ts',
            'src/**/use*.test.ts',
            ...DOM_TS_TESTS,
            ...MOCKING_NODE_TESTS,
          ],
        },
      },
      {
        extends: true,
        test: {
          // vi.mock() cannot reach a module an earlier file already loaded into a shared worker.
          name: 'node-mocks',
          environment: 'node',
          setupFiles: [],
          include: MOCKING_NODE_TESTS,
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          setupFiles: ['./src/test/setupDom.ts'],
          include: [
            'src/**/*.test.tsx',
            'src/**/use*.test.ts',
            ...DOM_TS_TESTS,
          ],
          exclude: [
            ...configDefaults.exclude,
            'tests/visual/**',
            'src/test/integration/**/*.integration.test.ts',
          ],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          setupFiles: ['./src/test/setupDom.ts', './src/test/msw/setup.ts'],
          include: ['src/test/integration/**/*.integration.test.ts'],
        },
      },
    ],
  },
  build: {
    rollupOptions: {
      output: {
        // Split stable, infrequently-changing vendor code into its own chunks so
        // it stays cached across app deploys instead of invalidating with every
        // build alongside app code, and can download in parallel with it.
        manualChunks(id: string) {
          if (/[/\\]src[/\\]lib[/\\]subscribeToFinancialRevision\.ts$|[/\\]node_modules[/\\]@neon[/\\]realtime[/\\]/.test(id)) return 'financial-realtime'
          if (/[/\\]node_modules[/\\](?:firebase|@firebase)[/\\]/.test(id)) return 'firebase-push'
          if (/[/\\]node_modules[/\\](?:qrcode|dijkstrajs|encode-utf8)[/\\]/.test(id)) return 'qrcode'
          // One named chunk lets the service worker leave them out of the install (see globIgnores).
          if (!isNativeBuild && NATIVE_ONLY_PLUGIN.test(id.replaceAll('\\', '/'))) return 'native-plugins'
          // The passkey plugin imports this one too, and chunking follows dependencies: without a home of
          // its own beside the Capacitor core, it would drag every native plugin onto the startup path.
          if (!isNativeBuild && /[/\\]node_modules[/\\]@capacitor[/\\]app[/\\]dist[/\\]esm[/\\]index\.js$/.test(id)) return 'api-client'
          if (id.includes('node_modules')) {
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) return 'vendor-react'
            // framer-motion is deliberately NOT pinned to a single chunk. main.tsx
            // loads its feature bundle through a dynamic import behind LazyMotion;
            // naming every framer-motion module 'vendor-motion' collapsed that
            // boundary back into one eagerly-fetched chunk, so the lazy import bought
            // nothing. Letting Rollup chunk it keeps the split point intact.
            if (id.includes('radix-ui') || id.includes('@radix-ui')) return 'vendor-radix'
          }
          // The offline drain/reconciliation state machine changes less often
          // than the app shell and is large enough to benefit from a parallel,
          // independently cached chunk.
          if (id.includes('/src/lib/outboxSync') || id.includes('\\src\\lib\\outboxSync')) return 'sync-engine'
          // The authenticated data coordinator is large, stable shell code. Keep it independently
          // cacheable and parallel without changing the eager total guarded below.
          if (id.includes('/src/app/useFinancialData') || id.includes('\\src\\app\\useFinancialData') ||
              id.includes('/src/app/financialData') || id.includes('\\src\\app\\financialData')) return 'financial-data'
          // Web-push support is used only after authentication and changes independently of
          // the app shell. Keep the orchestration helpers in their own cacheable chunk; the
          // much larger Firebase SDK is additionally loaded on demand by firebaseMessaging.
          if (id.includes('/src/lib/push/') || id.includes('\\src\\lib\\push\\')) return 'push-client'
          // Push reconciliation is reached only through the lazy post-launch bridge. Do not pin
          // its hook to a manual chunk: doing so creates an eager circular edge back to the entry.
          // The fetch/auth wrapper is a shared dependency of every hook that calls the API
          // (useAppSession, usePushNotifications, ...); giving it a stable name of its own
          // lets Rollup share one copy across those callers instead of anchoring it to
          // whichever caller's manual chunk it happens to be reached through first.
          if (id.includes('/src/lib/api/client') || id.includes('\\src\\lib\\api\\client') ||
              id.includes('/src/lib/auth/') || id.includes('\\src\\lib\\auth\\')) return 'api-client'
          // Note: the two ledger layouts are deliberately NOT split into their own
          // chunks. They are mutually exclusive at runtime, but measured separately the
          // mobile list is only ~1.4 kB of unique code while giving the desktop table its
          // own chunk pulled the rows' shared dependencies in with it (~62 kB). Keeping
          // both in LedgerView is smaller for every device.
        },
      },
    },
  },
  }
})
