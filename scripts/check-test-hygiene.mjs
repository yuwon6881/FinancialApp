import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const VISUAL_DIR = path.join(ROOT, 'tests', 'visual')
const SETUP_DOM = path.join(ROOT, 'src', 'test', 'setupDom.ts')

const errors = []

// 1. Keep MSW out of the shared DOM test setup so non-integration tests never pay MSW startup cost.
if (fs.existsSync(SETUP_DOM)) {
  const setupSource = fs.readFileSync(SETUP_DOM, 'utf8')
  if (/from\s+['"][^'"]*msw[^'"]*['"]/.test(setupSource)) {
    errors.push('src/test/setupDom.ts must not import MSW; keep MSW in src/test/msw/setup.ts (integration project only).')
  }
}

// 2. Reject unasserted `.screenshot(` writes and orphaned PNG baselines under tests/visual/.
if (fs.existsSync(VISUAL_DIR)) {
  const entries = fs.readdirSync(VISUAL_DIR, { withFileTypes: true })
  const specFiles = entries.filter(entry => entry.isFile() && entry.name.endsWith('.spec.ts'))
  const specContents = new Map()

  for (const spec of specFiles) {
    const fullPath = path.join(VISUAL_DIR, spec.name)
    const content = fs.readFileSync(fullPath, 'utf8')
    specContents.set(spec.name, content)
    const lines = content.split(/\r?\n/)
    lines.forEach((line, index) => {
      if (/\.screenshot\s*\(/.test(line)) {
        errors.push(`tests/visual/${spec.name}:${index + 1} unasserted .screenshot() call — use toHaveScreenshot() or remove temporary debug captures.`)
      }
    })
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || !entry.name.endsWith('-snapshots')) continue
    const ownerSpec = entry.name.slice(0, -'-snapshots'.length)
    const content = specContents.get(ownerSpec)
    const snapshotDir = path.join(VISUAL_DIR, entry.name)
    const pngs = fs.readdirSync(snapshotDir).filter(file => file.endsWith('.png'))

    if (!content) {
      errors.push(`tests/visual/${entry.name} has no matching spec file (${ownerSpec}).`)
      continue
    }

    // Collect every literal or template-prefix name passed to toHaveScreenshot(...).
    const literalNames = [...content.matchAll(/toHaveScreenshot\(\s*['"]([^'"]+?)\.png['"]/g)].map(match => match[1])
    const templatePrefixes = [...content.matchAll(/toHaveScreenshot\(\s*`([^`$]+)\$\{/g)].map(match => match[1])

    for (const png of pngs) {
      const matched = literalNames.some(base => png.startsWith(`${base}-`))
        || templatePrefixes.some(prefix => png.startsWith(prefix))
      if (!matched) {
        errors.push(`tests/visual/${entry.name}/${png} is orphaned (not referenced by toHaveScreenshot in ${ownerSpec}).`)
      }
    }
  }
}

if (errors.length > 0) {
  console.error('Test hygiene audit failed:\n' + errors.map(error => `  - ${error}`).join('\n'))
  process.exit(1)
}

console.log('Test hygiene audit passed.')
