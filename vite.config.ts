import { defineConfig, loadEnv, normalizePath, type Plugin, type Rolldown } from 'vite'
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
  'src/lib/appUpdate.test.ts',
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
  'src/lib/outboxWindows.test.ts',
  'src/lib/pageIdle.test.ts',
  'src/lib/push/*.test.ts',
  'src/lib/scanJobIds.test.ts',
  'src/lib/scrollLock.test.ts',
  'src/lib/search/recentSearches.test.ts',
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

// The app's own startup modules that lazy screens use too. A file imports others by a name that
// carries a hash of their content, so when a screen imports from the entry, and the entry names that
// screen, one edit anywhere renames nearly every file and each release is downloaded in full again.
// With the shared modules in a file of their own, nothing imports from the entry.
function findSharedModules(context: Pick<Rolldown.PluginContext, 'getModuleInfo'>): ReadonlySet<string> {
  const staticallyReached = (from: Iterable<string>) => {
    const reached = new Set(from)
    for (const id of reached) context.getModuleInfo(id)?.importedIds.forEach(imported => reached.add(imported))
    return reached
  }
  const startup = staticallyReached([normalizePath(path.resolve(import.meta.dirname, 'index.html'))])
  const screens = new Set<string>()
  // A Set hands out what is added while it is being walked, so screens opened by screens count too.
  const everything = new Set(startup)
  for (const id of everything) {
    for (const screen of context.getModuleInfo(id)?.dynamicallyImportedIds ?? []) {
      if (startup.has(screen) || screens.has(screen)) continue
      screens.add(screen)
      staticallyReached([screen]).forEach(reached => everything.add(reached))
    }
  }
  const usedByScreens = staticallyReached(screens)
  return new Set([...startup].filter(id => usedByScreens.has(id) && !id.includes('/node_modules/')))
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const isNativeBuild = mode === 'native'
  const isTest = mode === 'test'
  // Only the live site is given a realtime address. Without one the bundler drops the code behind it,
  // so previews and CI measured a smaller app than the release and passed limits it then failed.
  // Leaving the address to be looked up at run time keeps that code, and it is still undefined.
  const keepsRealtimeCode = !isTest && !isNativeBuild && !env.VITE_NEON_REALTIME_URL
  let sharedModules: ReadonlySet<string> | undefined
  return {
  define: keepsRealtimeCode
    ? { 'import.meta.env.VITE_NEON_REALTIME_URL': 'globalThis.__FINANCIALAPP_REALTIME_URL__' }
    : {},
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
        // The other six carry out Vault steps that need the server to do anything at all: previewing, uploading, sending
        // files that waited for a connection, moving a selection, clearing out an old year.
        // qrcode is only dynamically imported during online 2FA setup alongside api.setupTotp.
        // The assistant, the actions it asks for and the token list are the server's work too; opened
        // offline they explain themselves instead. SourceAppsSheet picks Android apps.
        // The password sheet too: the server checks both the password and the fingerprint it takes.
        // The home screen icons are read once by the phone, while it installs the app from the network.
        // Notifications use the other two, which stay.
        // The next release removes all of these files but the icons from the server while installed apps still ask for them,
        // so each one a screen opens must load through lazyScreen, which survives a missing file.
        globIgnores: ['**/UiSpecimen-*.js', '**/pdf-*.js', '**/financial-realtime-*.js', '**/firebase-push-*.js', '**/native-plugins-*.js', '**/qrcode-*.js',
          '**/stagedDocumentUpload-*.js', '**/stagedDocumentRetry-*.js', '**/DocumentPreviewSheet-*.js', '**/DocumentUploadSheet-*.js', '**/DocumentMoveSheet-*.js', '**/ExpiredYearDeleteModal-*.js',
          '**/PurchaseCaptureBridge-*.js', '**/PermissionSetupHost-*.js', '**/SourceAppsSheet-*.js',
          '**/AiAssistantPanel-*.js', '**/aiActions-*.js', '**/PersonalApiTokensBody-*.js', '**/ForecastView-*.js', '**/PasswordPromptModal-*.js',
          '**/icon-512*.png', '**/icon-192-maskable.png', '**/apple-touch-icon.png'],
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
    // Older browsers get a plain preload instead, so the startup files need not carry the stand-in.
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        codeSplitting: {
          // A group also takes what its modules import, unless a group with a higher priority has it.
          // Libraries therefore come first: each file only imports from the ones above it, so its name
          // stays the same, and installed apps keep their copy, until something it uses changes.
          groups: [
            { name: 'vendor-react', test: /[/\\]node_modules[/\\](?:react|react-dom|scheduler)[/\\]/, priority: 100 },
            { name: 'vendor-radix', test: /[/\\]node_modules[/\\](?:radix-ui|@radix-ui)[/\\]/, priority: 90 },
            // Only the part the startup path uses. main.tsx loads framer-motion's feature bundle through a
            // dynamic import behind LazyMotion, and naming every one of its modules here collapsed that
            // boundary into one eagerly fetched chunk, so the lazy import bought nothing.
            { name: 'vendor-motion', test: /[/\\]node_modules[/\\](?:framer-motion|motion-dom|motion-utils)[/\\]/, tags: ['$initial'], priority: 80 },
            { name: 'firebase-push', test: /[/\\]node_modules[/\\](?:firebase|@firebase)[/\\]/, priority: 60 },
            { name: 'qrcode', test: /[/\\]node_modules[/\\](?:qrcode|dijkstrajs|encode-utf8)[/\\]/, priority: 60 },
            {
              name: (id, context) => /[/\\]node_modules[/\\]/.test(id) || (sharedModules ??= findSharedModules(context)).has(id) ? 'shell' : null,
              tags: ['$initial'],
              priority: 50,
            },
            // The authenticated data coordinator is large: apart from the entry, both download in parallel.
            { name: 'financial-data', test: /[/\\]src[/\\]app[/\\](?:useFinancialData|financialData[/\\])/, tags: ['$initial'], priority: 45 },
            // One named chunk lets the service worker leave them out of the install (see globIgnores).
            // Below the shell too: the Capacitor core they all use belongs to the startup files.
            ...(isNativeBuild ? [] : [{ name: 'native-plugins', test: (id: string) => NATIVE_ONLY_PLUGIN.test(normalizePath(id)), priority: 40 }]),
            // Below the shell, whose modules it uses: above it, it would pull them out of the startup files.
            { name: 'financial-realtime', test: /[/\\]src[/\\]lib[/\\]subscribeToFinancialRevision\.ts$|[/\\]node_modules[/\\]@neon[/\\]realtime[/\\]/, priority: 40 },
            // Web-push orchestration, used only after sign-in. The much larger Firebase SDK is loaded on
            // demand by firebaseMessaging. Push reconciliation is reached only through the lazy
            // post-launch bridge, so its hook is not listed: that would tie it to the entry.
            { name: 'push-client', test: /[/\\]src[/\\]lib[/\\]push[/\\]/, priority: 40 },
            // Note: the two ledger layouts are deliberately NOT split into their own
            // chunks. They are mutually exclusive at runtime, but measured separately the
            // mobile list is only ~1.4 kB of unique code while giving the desktop table its
            // own chunk pulled the rows' shared dependencies in with it (~62 kB). Keeping
            // both in LedgerView is smaller for every device.
          ],
        },
      },
    },
  },
  }
})
