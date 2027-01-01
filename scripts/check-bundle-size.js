import fs from 'fs'
import path from 'path'
import zlib from 'zlib'

const distAssetsPath = path.join(process.cwd(), 'dist', 'assets')

// The React Compiler (see vite.config.ts) emits a memo cache per component, which costs
// bundle size to buy render time: it added ~7.3 kB to index and ~10.6 kB to LedgerView
// (gzip) when it was switched on. The budgets below were raised once to absorb that and
// should not drift further — they sit just above the measured sizes on purpose.
const budgets = [
  // 62.0: the compiler's memo caches plus the single-request boot decoder and the
  // If-None-Match revalidation layer. The eager-critical-path budget below is the one that
  // reflects cold-launch cost; this per-chunk limit exists to catch unexpected growth.
  // 71.5: raised from 68.25 for stability recovery projection enhancements, draft transaction validation/document handling, and cycle navigation updates. Measured 70.99.
  // 73.0: raised from 71.5 (71.10 before, 71.66 after). The push hook tells "off" from "could not
  // check", the cycle follows a changed start day, and Ctrl+K is claimed from text fields.
  // 48.0: lowered from 73.0 (measured 44.08). What the lazy screens share with it moved to `shell`.
  { name: 'index-*.js (main application)', pattern: /^index-.*\.js$/, limitKb: 48.0 },
  // 70.0: the shared half of the entry (measured 66.83). Every screen imports it, so each change to it
  // renames them all: code that only the entry needs does not belong here.
  // 72.0: raised from 70.0 (69.22 before, 70.49 after). A queued change now waits for what it depends
  // on and joins an add that never left, which is decided while it is made and while it is drawn. The
  // code that sends changes, words the result and builds its Undo left the startup files for it (see
  // outboxSender), so the critical path below stayed where it was.
  // 73.0: raised from 72.0 (71.39 before, 71.98 after). Typing in a form and saving an entry no longer
  // rewrite everything kept on the device: drafts wait for a pause, and each month has its own value.
  // Both are read by the entry and by lazy screens. What only Settings needs left the entry for it, so
  // the critical path below is lower than it was (216.75 before, 216.53 after).
  // 74.0: raised from 73.0 (72.79 before, 73.01 web / 73.11 native after). Dashboard decoding now
  // carries skipped bills and per-bucket trend balances, and outbox enqueue cancels or re-settles
  // unsent skips; the eager critical path stays under 217 kB.
  { name: 'shell-*.js', pattern: /^shell-.*\.js$/, limitKb: 74.0 },
  // 60.0: raised from 58.0 (54.40 before, 57.67 after). React itself used to sit in financial-data.
  { name: 'vendor-react-*.js', pattern: /^vendor-react-.*\.js$/, limitKb: 60.0 },
  // No vendor-motion budget: that chunk holds only the part of framer-motion the startup path
  // uses, and pinning all of it collapsed LazyMotion's split point (see vite.config.ts). Its cost
  // is covered by the critical-path budget below, which is the number that actually matters — the
  // feature bundle is now fetched after mount rather than before first paint.
  // 29: radix-ui 1.6.7 is ~1 kB gzip larger than 1.4.3, and that upgrade is not optional --
  // 1.4.3's FocusScope composed its container ref with an inline arrow, so opening any Radix
  // menu tripped React 19's nested-update ceiling (#185) and crashed the shell. Converting the
  // one-menu Menubar to DropdownMenu paid most of it back; the critical-path budget below, which
  // is the number that actually matters for cold launch, still has headroom. Measured 28.01.
  { name: 'vendor-radix-*.js', pattern: /^vendor-radix-.*\.js$/, limitKb: 29.0 },
  // 35.5: the transfer-volume summary, addressable ledger filters, and shared
  // sorting controls, plus the shared-receipt scan picker that moved into the
  // transaction form (the split *editor* is still a lazy chunk of its own). Raised
  // from 33.75 for the emergency-fund top-up offer, which has to live here: it is
  // decided while an income amount is being typed, so it cannot be deferred past the
  // form it belongs to, and its editable amount needs the validation and per-bucket
  // breakdown in the same place. Its math sits in lib/stabilityRecovery.ts and the
  // Today card shares none of it, importing only the type. This
  // view is interaction-heavy, so its compiler memo caches are retained; the eager
  // critical-path budget still guards cold-launch cost.
  // 38.75: raised from 35.5 (measured 38.42, up from 31.07). Bulk delete/restore brings the
  // selection layer, its two confirm modals and the grouped-Undo payloads into this view, and
  // the selection layer is deliberately *not* lazy -- behind a fallback it renders and then
  // replaces the list on first visit, replaying the entrance animation. This view is lazy, so
  // none of it lands on cold launch; the critical-path budget below remains the cold-start gate.
  // 39.0: raised from 38.75 (measured 38.85). The per-bucket net in the page-total footers,
  // plus lib/bucketAttribution.ts behind it. It cannot be deferred: it is part of the totals row
  // that renders with the list, and it is the only figure that reads correctly in a single-bucket
  // view, where debit and credit are both zero because the rows are transfers.
  // 40.0: raised from 39.0 (measured 39.56). The emergency-fund reload answer -- the required
  // Required/NotRequired choice on any drawdown, its validation and mapping, and the intent badge
  // on both row layouts -- plus the three-state recurring/wishlist filters. The answer cannot be
  // deferred: the form refuses to save without it, so it belongs in the form's own chunk, and the
  // badge renders with every row. The replay math it reads lives in lib/stabilityRecovery.ts,
  // already on the eager graph via optimisticDashboard, so this chunk does not duplicate it.
  // 38.0: raised from 24.0 (measured 36.31) so Investment Plan and Security cards ship with
  // SettingsView. Vite's generated dependency-preload wrapper could remain pending forever for
  // those runtime chunks; keeping the focused components in the already-lazy Settings route
  // removes that failure path without adding them to the eager application graph.
  // 41.5: raised from 38.0 (measured 39.89) for editable portfolio groups and drift settings in the
  // Investment Plan card, which must stay in this chunk for the reason above.
  // 44.0: raised from 41.5 (41.40 before, 42.26 after). Notifications names what the phone or the
  // browser itself is blocking and offers the way out, and security actions say what they signed
  // out. It is text and states on a page that loads on demand.
  { name: 'SettingsView-*.js', pattern: /^SettingsView-.*\.js$/, limitKb: 44.0 }
]

function getGzipSize(filePath) {
  const fileBuffer = fs.readFileSync(filePath)
  const gzipBuffer = zlib.gzipSync(fileBuffer)
  return gzipBuffer.length
}

if (!fs.existsSync(distAssetsPath)) {
  console.error('Error: dist/assets directory not found. Please run "npm run build" first.')
  process.exit(1)
}

// Everything the browser must download before it can render anything: the entry chunk
// plus its transitive *static* imports. Dynamically imported chunks (lazy views, the
// Framer Motion feature bundle) are excluded by design — deferring them is the point.
// This is the single number that tracks cold-launch cost on a phone, and it is the gate
// that stops a stray static import from quietly pulling a deferred chunk back onto the
// critical path.
// 186.0. Held at this number through the tax relief vault and savings goals rather than raised for
// them: the growth they added was paid for by deferring the "Delete Category" replacement picker
// (see useFinancialData), whose static import had been dragging the shared CustomSelect /
// AnchoredPopover / DatePicker chunk onto this path for a modal most launches never open. For
// reference it was ~219 kB before LazyMotion: framer-motion's 42 kB feature bundle sat on the
// critical path and now does not.
// 188.5: raised from 188.0 for the optimistic income-split projection (lib/incomeSplitProjection.ts).
// It has to sit here — the rows are generated in applyOpsToList, which the eager data hook runs on
// every render — and without it a salary was the one mutation with no offline preview at all.
// 188.6: raised from 188.5 for the background price-refresh indicator pill
// (useInvestmentPortfolio.ts isSyncRefreshing state + isBackgroundRefreshing derived value).
// InvestmentsView itself is lazy, but the shared chunk it pulls in grew by ~0.04 kB gzip.
// 191.75: raised from 188.6 (measured 191.43, against 188.08 for the previous commit). The same
// eight chunks as before -- nothing lazy was dragged eager -- and the growth is in two of them:
// index +2.33 for the recurring-occurrence lifecycle (see its budget above), and push-hook +1.14
// for the per-device reconciliation, which has to run at mount because a device the server still
// lists as registered but whose browser permission was revoked must be unsubscribed before any
// switch is drawn from it.
// 195.5: raised from 191.75 (measured 194.68) for stability recovery projections and cycle navigation state.
// 197.0: raised from 195.5 (measured 195.47 locally, 195.52 in CI). The same eight chunks -- nothing
// lazy was dragged eager -- and the growth is spread across five eager lib modules the verification
// work corrected: api/client, accountProjection, bucketAttribution, incomeSplit and
// transactionReportSemantics. **The headroom is the point of this raise, not the growth.** At 195.5
// the budget sat 0.03 kB *under* the measured size, so the same commit passed locally and failed in
// CI purely on a gzip implementation difference between the two Node builds. A budget whose margin is
// smaller than that variance tests the build machine, not the bundle. Keep roughly 1.5 kB of slack
// here when raising, and raise for a measured cause -- never to clear a red build.
// 198.5: raised from 197.0 (measured 196.97). Still the same eight chunks -- nothing lazy became
// eager. The growth is the header search trigger in TopNav, which is eager by nature: it changed
// from a 36px icon chip into a field-shaped control carrying a placeholder and a Ctrl K hint,
// because the icon read as one more command glyph and nothing on screen said the app could find a
// record. The corner hit-area fix that came with it costs no JS at all -- it is one CSS rule on
// the header, not a class per button, which is what kept this raise to 1.5 kB. Note the measured
// 196.97 already sat 0.03 kB under the old limit, which is the same sub-variance margin the 197.0
// note below warns about; this restores the ~1.5 kB of slack that rule asks for.
// 200.0: raised from 198.5 (measured 198.47 locally, 198.52 in CI). The same eight chunks remain on the
// critical path. The slight increase reflects cross-platform zlib compression variance between Linux
// CI and Windows builds (~0.05 kB), restoring the ~1.5 kB buffer against build-machine differences.
// 201.5: raised from 200.0 after measuring 200.01 for the actionable sync-failure feedback. The
// critical path still contains the same seven chunks; the eager additions are the existing alert
// banner and the failed-sync toast action, which must be available before any lazy view opens. The
// 1.5 kB headroom retains the established allowance for Windows/Linux gzip variance.
// 203.5: raised from 201.5 after measuring 202.03 for the god-module decomposition. `src/types.ts`
// became a ten-file barrel, and `src/lib/outbox.ts` split into queue types, ids, list ordering,
// toasts, enqueue, setting projection, projection rows, cross-entity and same-entity projection,
// and sanitize. The code itself did not grow -- the cost is the extra module wrappers those files
// add to the eager path plus the `ProjectionRows` holder the two projection modules share. The same
// seven chunks remain on the critical path; nothing lazy became eager, and the raise keeps the
// established ~1.5 kB of slack for Windows/Linux gzip variance.
// 210.5: raised from 203.5 (measured 208.88). The remaining oversized files (useFinancialData.tsx,
// stabilityRecovery.ts, outboxSync.ts, App.tsx, etc.) were decomposed under the 500-line hard ceiling.
// The growth represents module boundaries and per-hook React Compiler caches across the split pieces.
// The same seven chunks remain on the critical path; nothing lazy became eager, and the 1.5 kB headroom
// preserves the cross-platform gzip variance buffer.
// 212.5: raised from 210.5 (measured 210.77). The shell now decides which tabs get the shared cycle
// switcher, so the gate and its props sit on the eager path; the control itself is a lazy chunk of
// its own (CycleSwitcher-*.js, 1.33 kB) and is fetched with the page that shows it. The rest is the
// whole-word search matcher and the move toast, both of which are already-eager modules. The same
// seven chunks remain on the critical path, and the raise restores the ~1.5 kB variance headroom.
// 214.75: raised from 212.5 (measured 213.12). Accepting an AI category-flow correction now uses
// the already-eager category outbox/undo coordinator, so no lazy surface moved onto the startup
// path. The narrowly scoped increase restores the established cross-platform gzip headroom.
// 217.25: raised from 214.75 (measured 215.80) for the server-authored refresh-slice contract.
// Parsing mutation response metadata and selecting an atomic partial bootstrap must remain in the
// eager outbox/data coordinator; deferring it would restore the full-bootstrap network cost this
// work removes. The same nine chunks remain eager, and the limit keeps the established ~1.5 kB
// Windows/Linux gzip variance margin.
// 219.5: raised from 217.25 (measured 217.83). The same nine chunks remain eager; restores the
// established ~1.5 kB headroom for cross-platform gzip variance.
// 221.0: raised from 219.5 (measured 219.44, i.e. 0.06 kB of slack, well inside the toolchain's own
// variance). The panel shell had 39 hand-rolled copies; consolidating them onto one helper let the
// design-system audit finally reject the shell by its marker instead of one exact spelling. The cost
// is the `ui/panelStyles` module boundary plus its tone map, reached from four already-eager ui
// files (CycleSwitcher, InteractiveCard, CycleSkeleton, FeatureSkeletons). The same nine chunks
// remain eager -- nothing lazy moved onto the startup path -- and the limit restores the established
// ~1.5 kB margin. Note the precache ceiling is a fixed invariant (PERF-02) with ~1.8 kB left, so
// further shared-primitive adoption needs an offsetting reduction rather than another raise.
// 222.0: raised from 221.0 (measured 220.47, i.e. 0.53 kB of slack, under the toolchain's own
// variance). `cn` now uses extendTailwindMerge to declare the semantic type and radius scales, and
// that configuration is eager because `cn` is. It buys back a real defect: a stock tailwind-merge
// reads `text-eyebrow` as a `text-*` colour, so `cn('text-eyebrow', 'text-muted-foreground')`
// resolved them as one conflict and deleted the role -- 206 class lists were exposed to losing their
// size and weight. The same nine chunks remain eager and the limit restores the ~1.5 kB margin.
// 223.5: raised from 222.0 (measured 222.03). PWA experience integration, launcher shortcuts handling,
// push preview settings, and durable scan queue enhancements. Restores the established ~1.5 kB margin
// for cross-platform gzip variance.
// 225.5: raised from 223.5 (measured 223.93). Native app lifecycle and Capacitor biometrics/push integrations
// for native platform support. Restores the established ~1.5 kB margin for cross-platform gzip variance.
// 227.0: raised from 225.5 (measured 225.57; 225.33 before the change). Credit-card accounts add a
// credit limit that the eager wire mapping must deobfuscate and the eager reconcile projection must
// carry, so a queued limit change shows before sync. The card helpers and the Pay card prefill stay
// lazy (Settings and an on-demand import). The same seven chunks remain eager, and the limit
// restores the established ~1.5 kB margin.
// 228.5: raised from 227.0 (measured 227.04; 226.68 before the change). The Forecast workspace adds
// one route, its lazy import and a profile-menu entry; the view, its API client and scenario logic
// stay in a lazy chunk. The same seven chunks remain eager, and the limit restores the ~1.5 kB margin.
// 230.0: the catch-up hook and its outbox-aware load tracking add 0.32 kB (228.55 measured).
// The lifecycle coordinator and Neon SDK remain lazy. Keep roughly 1.5 kB of gzip variance margin.
// 231.75: raised from 230.0 (229.94 measured prior to adding bootstrap aiConfigured gating across the
// shell/nav, savings-goal completedAmount wire mapping, online/offline row-sync announcements, and
// optimistic loan settlement payoffDate, 230.13 measured after). Same 7 eager chunks; restores the ~1.5 kB variance margin.
// 234.0: raised from 231.75 (231.24 measured at the previous commit, 232.49 after). A salary now
// splits with the income plan in force when it was posted, and the offline preview has to match:
// the plan-history lookup (lib/incomePlanHistory) runs inside applyOpsToList and the account
// projection, which the eager data hook runs on every render, and queued settings carry the time
// they were made. Same 7 eager chunks -- nothing lazy moved onto the startup path; restores the
// ~1.5 kB variance margin.
// 236.5: raised from 234.0 (233.95 measured at the previous commit, 234.97 after). Queued changes now
// project onto Stability withdrawals carried in from earlier cycles (lib/stabilityCarriedChanges),
// which has to run beside the other offline previews the eager data hook builds on every render, and
// the navigation model learned Plan's grouped sections. Same 7 eager chunks -- nothing lazy moved onto
// the startup path; restores the ~1.5 kB variance margin.
// 239.0: raised from 236.5 (236.21 measured at the previous commit, 237.40 after). A queued theme or
// Sensitive mode change is now undone on its own instead of taking the whole settings row with it,
// and a queued investment plan is reconciled with the holdings it changes. Both run in the outbox
// projection the eager data hook builds on every render. Same 7 eager chunks -- nothing lazy moved
// onto the startup path; restores the ~1.5 kB variance margin.
// 217.0: lowered from 239.0 (239.24 before, 211.72 after). Radix served the account menu alone and
// now arrives with it, just after the first screen (see UserProfileDropdown). About 5 kB is free on
// purpose: releases kept failing on the last tenths.
const CRITICAL_PATH_LIMIT_KB = 217.0
const PRECACHE_RAW_LIMIT_KB = 3 * 1024
// The Capacitor build ships its files inside the app and has no service worker, so there is no
// install to cap: only the startup and per-chunk limits apply to it.
const isNativeBuild = process.argv.includes('--native')

const entryChunk = files => files.find(f => /^index-.*\.js$/.test(f))

// Static imports only: `from"./chunk.js"` / `import"./chunk.js"`. A dynamic
// `import("./chunk.js")` is deliberately not matched.
const staticImports = file => [...fs.readFileSync(path.join(distAssetsPath, file), 'utf8')
  .matchAll(/(?:from|import)"\.\/([A-Za-z0-9_.-]+\.js)"/g)].map(match => match[1])

function criticalPathChunks(files) {
  const entry = entryChunk(files)
  if (!entry) return null
  const seen = new Set()
  const queue = [entry]
  while (queue.length) {
    const file = queue.shift()
    if (seen.has(file)) continue
    seen.add(file)
    queue.push(...staticImports(file).filter(imported => files.includes(imported)))
  }
  return [...seen]
}

const files = fs.readdirSync(distAssetsPath)
let failed = false

console.log('Checking bundle budgets (gzip):')
console.log('=================================')

for (const budget of budgets) {
  const matchedFile = files.find(f => budget.pattern.test(f))
  if (!matchedFile) {
    console.error(`[FAIL] No file matched pattern: ${budget.name}`)
    failed = true
    continue
  }

  const fullPath = path.join(distAssetsPath, matchedFile)
  const sizeBytes = getGzipSize(fullPath)
  const sizeKb = sizeBytes / 1024
  const passed = sizeKb <= budget.limitKb

  const status = passed ? '[PASS]' : '[FAIL]'
  console.log(`${status} ${budget.name}: ${sizeKb.toFixed(2)} kB (limit: ${budget.limitKb} kB)`)

  if (!passed) {
    failed = true
  }
}

const criticalChunks = criticalPathChunks(files)
if (!criticalChunks) {
  console.error('[FAIL] No index-*.js entry chunk found for the critical-path budget')
  failed = true
} else {
  const totalKb = criticalChunks
    .reduce((sum, f) => sum + getGzipSize(path.join(distAssetsPath, f)), 0) / 1024
  const passed = totalKb <= CRITICAL_PATH_LIMIT_KB
  console.log(
    `${passed ? '[PASS]' : '[FAIL]'} eager critical path (${criticalChunks.length} chunks): ` +
    `${totalKb.toFixed(2)} kB (limit: ${CRITICAL_PATH_LIMIT_KB} kB)`
  )
  if (!passed) failed = true
}

// The entry names every screen. If one of them imports from it in return, an edit to any screen renames
// nearly every file, and installed apps download almost everything again with each release.
const importingEntry = files.filter(f => f.endsWith('.js') && staticImports(f).includes(entryChunk(files)))
console.log(`${importingEntry.length ? '[FAIL]' : '[PASS]'} chunks importing from the entry: ${importingEntry.join(', ') || 'none'}`)
if (importingEntry.length) failed = true

// Precache assets: emitted app assets that Workbox injects into self.__WB_MANIFEST for offline routing.
// Exclude sw.js itself: the service worker bundle is emitted to dist/sw.js (Workbox swDest) and
// executed by the browser; Workbox automatically ignores swDest and never precaches the worker inside its own cache.
const precacheExtensions = new Set(['.js', '.css', '.html', '.ico', '.png', '.svg', '.webmanifest'])
function walkFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const fullPath = path.join(directory, entry.name)
    return entry.isDirectory() ? walkFiles(fullPath) : [fullPath]
  })
}
const precacheFiles = walkFiles(path.join(process.cwd(), 'dist')).filter(filePath => {
  const name = path.basename(filePath)
  if (name === 'sw.js' || name === 'sw.js.map' || /^UiSpecimen-.*\.js$/.test(name)) return false
  // Mirrors globIgnores in vite.config.ts: the lazy pdfjs renderer is not precached, so it
  // must not count against the ceiling either.
  if (/^pdf-.*\.js$/.test(name)) return false
  if (/^financial-realtime-.*\.js$/.test(name)) return false
  if (/^firebase-push-.*\.js$/.test(name)) return false
  if (/^native-plugins-.*\.js$/.test(name)) return false
  if (/^qrcode-.*\.js$/.test(name)) return false
  // Screens of the native apps alone.
  if (/^(PurchaseCaptureBridge|PermissionSetupHost|SourceAppsSheet)-.*\.js$/.test(name)) return false
  // Home screen icons, which the phone reads from the network while it installs the app.
  if (/^(icon-512.*|icon-192-maskable|apple-touch-icon)\.png$/.test(name)) return false
  // The assistant, the token list and the forecast, which only the server can answer. Leaving the
  // forecast out pays for what search learned to find (3051 kB before, 3085 with both, 3026 after).
  // The password sheet too, whose password and fingerprint the server checks. It pays for queued bill
  // payments and purchases showing in the account balances (3073.66 kB before).
  if (/^(AiAssistantPanel|aiActions|PersonalApiTokensBody|ForecastView|PasswordPromptModal)-.*\.js$/.test(name)) return false
  // Vault steps only the server can carry out: previewing, uploading, resending, moving and clearing out a year.
  // Leaving the preview sheet out pays for the skipped-bill undo, account sheet and multi-bucket trend additions
  // (3078.59 kB before, ~3066 kB after).
  if (/^(stagedDocumentUpload|stagedDocumentRetry|DocumentPreviewSheet|DocumentUploadSheet|DocumentMoveSheet|ExpiredYearDeleteModal)-.*\.js$/.test(name)) return false
  return precacheExtensions.has(path.extname(name)) || /^geist-latin-wght-normal-.*\.woff2$/.test(name)
})
if (!isNativeBuild) {
  const precacheRawKb = precacheFiles.reduce((sum, filePath) => sum + fs.statSync(filePath).size, 0) / 1024
  const precachePassed = precacheRawKb <= PRECACHE_RAW_LIMIT_KB
  console.log(
    `${precachePassed ? '[PASS]' : '[FAIL]'} PWA precache raw size (${precacheFiles.length} files): ` +
    `${precacheRawKb.toFixed(2)} kB (limit: ${PRECACHE_RAW_LIMIT_KB} kB)`
  )
  if (!precachePassed) failed = true
}

if (failed) {
  console.error('\nError: One or more bundle budgets exceeded!')
  process.exit(1)
} else {
  console.log('\nSuccess: All bundle budgets passed!')
  process.exit(0)
}
