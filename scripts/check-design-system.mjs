import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = process.cwd()
const SRC = path.join(ROOT, 'src')
const THEME_CSS = fs.readFileSync(path.join(SRC, 'index.css'), 'utf8')
const PALETTE_NAMES = 'blue|indigo|sky|cyan|green|emerald|teal|lime|orange|red|rose|amber|yellow|violet|purple|fuchsia|pink|slate|gray|zinc|neutral'
const CONTROL_IMPLEMENTATIONS = new Set([
  'src/components/ui/Input.tsx',
  'src/components/ui/Textarea.tsx',
  'src/components/ui/Checkbox.tsx',
  'src/components/ui/RangeInput.tsx',
])

const BUTTON_VARIANTS = new Set(['primary', 'secondary', 'tertiary', 'destructive', 'destructive-outline'])
const BUTTON_SIZES = new Set(['sm', 'md', 'lg', 'icon'])

// The three primitives where a raw <button> *is* the implementation boundary. Named explicitly
// rather than exempting all of src/components/ui/, so a new shared component cannot quietly
// hand-roll its own button element instead of composing Button.
const RAW_BUTTON_IMPLEMENTATIONS = new Set([
  'src/components/ui/Button.tsx',
  'src/components/ui/InteractiveCard.tsx',
  'src/components/ui/PillSwitch.tsx',
])

// Shared primitives own their own focus treatment: an outline for actions, a border+ring for text
// entry, both keyed to --ring. A call site that cancels it leaves keyboard users relying on the
// `!important` net in index.css, and the several ad-hoc replacement rings this rule replaced had
// drifted to four different colours. Feature code cannot render a focusable control any other way,
// because raw <button>/<input>/<textarea> are already rejected above.
const FOCUS_OWNING_PRIMITIVES = new Set([
  'Button', 'IconButton', 'InteractiveCard', 'Tabs', 'Input', 'Textarea', 'Checkbox',
  'RangeInput', 'CustomSelect', 'DatePicker', 'CurrencySelect', 'SmartAmountInput', 'ToggleButton',
])
const FOCUS_SUPPRESSION = /\b(?:[a-z-]+:)*(?:outline-none|outline-hidden|ring-0)\b/
// Every entry needs a stated reason, and the two kinds are not equivalent.
//
// Composition (permanent): a borderless field composed inside a shell that carries the border and
// focus treatment for the pair. Giving the inner field its own ring would paint two nested
// indicators. `AiAssistantPanel` is the extreme case -- its textarea is deliberately transparent
// and sits over a highlighted mirror, so the field itself has no visible surface at all. This
// pattern is now hand-rolled four times and should become a shared field-in-shell primitive.
//
// Tracked debt (temporary): re-implements the control contract instead of composing it. Listed so
// the rule can hold the line today, and scheduled for the control-contract migration, which will
// move its baselines.
const FOCUS_OVERRIDE_EXCEPTIONS = new Map([
  ['src/components/search/GlobalSearch.tsx', 'composition: field delegates focus styling to its shell'],
  ['src/components/ledger/LedgerFilterBar.tsx', 'composition: field delegates focus styling to its shell'],
  ['src/components/AiAssistantPanel.tsx', 'composition: transparent textarea over a highlighted mirror'],
  ['src/components/settings/ManageableNameList.tsx', 'tracked debt: hand-rolled control styling, pending control-contract migration'],
])

// A <label> forwards its activation to the first *labelable* descendant, and `button` is
// labelable. So a button standing ahead of the real control inside a label silently steals every
// click on the label's whole box -- that is how clicking a slider's name or its percentage badge
// came to toggle the lock button beside it. Allowed only where a labelable control (an input)
// precedes the button, which is the trailing clear-search affordance pattern.
const LABEL_WRAPPED_BUTTON_EXCEPTIONS = new Set([
  'src/components/settings/ManageableNameList.tsx',
])

// Each entry is a literal that this file is allowed to contain despite the theme-colour rule.
// Every occurrence is stripped before the rule runs, so an exception covers a repeated literal
// rather than only its first use.
const THEME_EXCEPTIONS = new Map([
  // The installed-PWA system bars need real hex: they are baked into the WebAPK and cannot read a
  // CSS variable. See INVARIANTS.md DS-07.
  ['src/lib/nativeUi.ts', ['#090b11', '#f5f6f8']],
  ['src/components/TwoFactorSection.tsx', ['bg-white']],
  ])

// Every quoted string that plausibly holds a Tailwind class list, so a rule can test the set of
// classes rather than their order. Deliberately loose: a false positive costs one extra check, a
// missed class list costs a rule that looks enforced and is not.
const CLASS_LIST = /["'`]([^"'`\r\n]*\b(?:uppercase|font-(?:bold|semibold|medium))\b[^"'`\r\n]*)["'`]/g

function quotedClassLists(text) {
  return [...text.matchAll(CLASS_LIST)].map(match => match[1])
}

const errors = []
const relative = file => path.relative(ROOT, file).replaceAll('\\', '/')
const lineOf = (sourceFile, node) => sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1
const report = (file, sourceFile, node, message) => {
  errors.push(`${relative(file)}:${lineOf(sourceFile, node)} ${message}`)
}

function allSourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(directory, entry.name)
    if (entry.isDirectory()) return allSourceFiles(full)
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.(test|spec)\.(ts|tsx)$/.test(entry.name)) return []
    return [full]
  })
}

function jsxTagName(node) {
  const tag = node.tagName
  return ts.isIdentifier(tag) ? tag.text : tag.getText()
}

function attribute(node, name) {
  return node.attributes.properties.find(property =>
    ts.isJsxAttribute(property) && property.name.getText() === name)
}

function stringAttributeValue(node, name) {
  const property = attribute(node, name)
  if (!property || !ts.isJsxAttribute(property) || !property.initializer) return undefined
  return ts.isStringLiteral(property.initializer) ? property.initializer.text : undefined
}

const isClassLiteral = node => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
  || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)

// Every module-level `const NAME = 'classes'`, so a class list a call site interpolates rather than
// spells out is still visible to these rules. Three squeezed ledger actions hid behind one.
function stringConstants(sourceFile) {
  const table = new Map()
  const visit = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer
      && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer))) {
      table.set(node.name.text, node.initializer.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return table
}

// Overrides are rarely a plain string: most are template literals with a conditional inside. Gather
// every literal chunk of the expression so a class hidden in a ternary branch is still seen.
function classNameLiterals(node, constants) {
  const property = attribute(node, 'className')
  if (!property || !ts.isJsxAttribute(property) || !property.initializer) return ''
  const chunks = []
  const collect = current => {
    if (isClassLiteral(current)) { chunks.push(current.text); return }
    if (constants && ts.isIdentifier(current) && constants.has(current.text)) {
      chunks.push(constants.get(current.text))
      return
    }
    ts.forEachChild(current, collect)
  }
  collect(property.initializer)
  return chunks.join(' ')
}

/**
 * One class list per branch a className expression can produce. A rule about what a *state* paints
 * -- the selected option, the checked segment -- has to see that state on its own; folding every
 * ternary branch into one string makes a missing `hover:` in one of them invisible.
 */
function classNameBranches(node, constants) {
  const property = attribute(node, 'className')
  if (!property || !ts.isJsxAttribute(property) || !property.initializer) return []
  const branches = []
  const walk = (current, carried) => {
    if (!current) return
    if (isClassLiteral(current)) { branches.push([...carried, current.text].join(' ')); return }
    if (constants && ts.isIdentifier(current) && constants.has(current.text)) {
      branches.push([...carried, constants.get(current.text)].join(' '))
      return
    }
    if (ts.isConditionalExpression(current)) {
      walk(current.whenTrue, carried)
      walk(current.whenFalse, carried)
      return
    }
    if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      walk(current.right, carried)
      return
    }
    ts.forEachChild(current, child => walk(child, carried))
  }
  walk(property.initializer, [])
  return branches
}

// A square box the call site sizes itself, with no padding of its own. Every Button size but `icon`
// carries horizontal padding, and `size-7` minus `px-4` leaves a negative content box: the icon
// inside then shrinks to zero and the control renders as an empty pill. This is how the category
// flow segments, the reorder grips and the inline ledger actions all lost their icons at once.
const AUTHORED_BOX = /(^|\s|:)(size-\d|size-\[|aspect-square|place-items-center)/
const AUTHORED_PADDING = /(^|\s|:)(p-\d|px-\d|pl-\d|pr-\d|p-0|px-0)/
// A `:hover` rule outranks a plain `bg-*`, so a variant's hover background replaces any surface the
// call site paints -- taking a foreground colour chosen for that surface with it. A selected
// dropdown option turned dark-on-dark exactly this way.
const AUTHORED_BACKGROUND = /(^|\s)bg-(?!transparent(?:\s|$))[\w./[\]-]+/
const HOVER_BACKGROUND = /(^|\s)hover:bg-/
const VARIANT_BACKGROUND = {
  primary: 'bg-ink', secondary: 'bg-background', tertiary: null, destructive: 'bg-destructive', 'destructive-outline': null,
}
// `Button` centres its label, which is right for an action and wrong for a row. A call site that
// says `text-left` and stops there gets a left-aligned *text run* inside a centred flex line.
// A control stretched over the content it activates -- the clickable face of a card, a bill node,
// a metric tile. Its own hover fill paints *on top of* that content, so the variant's muted sheet
// washed the text underneath it out; the host element owns the hover feedback instead.
const IS_FULL_BLEED_OVERLAY = /(^|\s)absolute(\s|$)/
const COVERS_ITS_HOST = /(^|\s)inset-0(\s|$)/
const HOVER_TRANSPARENT = /(^|\s)hover:bg-transparent(\s|$)/
const SAYS_TEXT_LEFT = /(^|\s)text-left(\s|$)/
const SAYS_JUSTIFY = /(^|\s|:)justify-/
const SAYS_BLOCK_FLOW = /(^|\s|:)(block|grid|contents)(\s|$)/

// FormField renders <label for={controlId}> and hands controlId down through context; only a
// control that reads that context adopts it. A control that sets its own id inside a FormField
// that did not name one therefore leaves the label pointing at an id no element has -- which is
// what the two loan-form fields that pair two controls were doing.
const FORM_FIELD_CONTROLS = new Set([
  'Input', 'Textarea', 'Checkbox', 'RangeInput', 'CustomSelect', 'DatePicker',
  'CurrencySelect', 'SmartAmountInput', 'CategoryReplacementSelect',
])

const parsedFiles = new Map(allSourceFiles(SRC).map(file => [file, ts.createSourceFile(
  file,
  fs.readFileSync(file, 'utf8'),
  ts.ScriptTarget.Latest,
  true,
  file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
)]))

// On a page a `tertiary` action sits beside a heading or in a toolbar, and its neighbours say what
// it is. Inside a sheet or popover nothing does: "Skip", "View bill" and "Delete" shipped as loose
// words in the middle of the content. So a labelled action there has to have an edge. What may stay
// bare is a control that is not a lone label: an icon, one choice of a set (its track is the edge),
// or a row or overlay whose class list states its own shape.
const CHOICE_ROLES = new Set(['radio', 'tab', 'option', 'menuitem'])
const OVERLAY_SURFACES = new Set(['BottomSheet', 'AnchoredPopover'])
const STATES_OWN_SHAPE = /(^|\s|:)(w-full|size-full|flex-1|flex-col|inset-0|inset-y-0|text-left|justify-(?:start|between)|border(?:-|\s|$)|bg-(?!transparent(?:\s|$)))/

function resolveImport(fromFile, specifier) {
  if (!specifier.startsWith('.')) return undefined
  const target = path.resolve(path.dirname(fromFile), specifier)
  return ['', '.tsx', '.ts', `${path.sep}index.tsx`, `${path.sep}index.ts`]
    .map(suffix => target + suffix)
    .find(candidate => parsedFiles.has(candidate))
}

function rendersOverlay(sourceFile) {
  let found = false
  const scan = node => {
    if (found) return
    if ((ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) && OVERLAY_SURFACES.has(jsxTagName(node))) {
      found = true
      return
    }
    ts.forEachChild(node, scan)
  }
  scan(sourceFile)
  return found
}

/**
 * The component files whose whole output lands inside a sheet: the sheets themselves, by name, and
 * every component that nothing but those files imports. A component also used on a page stays out,
 * because there a bare action can be right.
 */
function overlayOnlyFiles() {
  const importers = new Map([...parsedFiles.keys()].map(file => [file, new Set()]))
  for (const [file, sourceFile] of parsedFiles) {
    const scan = node => {
      const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : undefined
      if (specifier && ts.isStringLiteral(specifier)) {
        const target = resolveImport(file, specifier.text)
        if (target) importers.get(target).add(file)
      }
      ts.forEachChild(node, scan)
    }
    scan(sourceFile)
  }
  const overlay = new Set([...parsedFiles].filter(([file, sourceFile]) =>
    /(?:Sheet|Sheets|Modal|Modals)\.tsx$/.test(file) && rendersOverlay(sourceFile)).map(([file]) => file))
  for (let grew = true; grew;) {
    grew = false
    for (const [file, from] of importers) {
      if (overlay.has(file) || !file.endsWith('.tsx') || from.size === 0) continue
      if ([...from].every(importer => overlay.has(importer))) {
        overlay.add(file)
        grew = true
      }
    }
  }
  return overlay
}

function isInsideOverlay(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isJsxElement(parent) && parent.openingElement !== node && OVERLAY_SURFACES.has(jsxTagName(parent.openingElement))) return true
    // Content handed over as a prop, such as a sheet's footer.
    if ((ts.isJsxOpeningElement(parent) || ts.isJsxSelfClosingElement(parent)) && OVERLAY_SURFACES.has(jsxTagName(parent))) return true
  }
  return false
}

/** Every value a `variant={...}` can take, so a tertiary branch of a conditional is still seen. */
function variantValues(node) {
  const property = attribute(node, 'variant')
  if (!property?.initializer) return []
  if (ts.isStringLiteral(property.initializer)) return [property.initializer.text]
  const values = []
  const scan = current => {
    if (ts.isConditionalExpression(current)) { scan(current.whenTrue); scan(current.whenFalse); return }
    if (ts.isStringLiteral(current)) { values.push(current.text); return }
    if (ts.isJsxExpression(current) || ts.isParenthesizedExpression(current)) scan(current.expression)
  }
  scan(property.initializer)
  return values
}

const OVERLAY_FILES = overlayOnlyFiles()

for (const [file, sourceFile] of parsedFiles) {
  const fileName = relative(file)
  const sourceText = sourceFile.text
  // Any unit, not just px: two nav labels sat at text-[0.625rem] (10px) and one at
  // text-[0.6875rem] (11px), under the 12px minimum, because the rule only looked for px.
  if (/text-\[[\d.]+(?:px|rem|em|pt|%)\]/.test(sourceText)) {
    errors.push(`${fileName}:1 Arbitrary typography sizes are not allowed; use a role from the shared type scale.`)
  }

  // The eyebrow label -- the small uppercase caption over a metric, a definition term or a filter
  // group -- had been spelled eight ways: bold, semibold or medium, crossed with tracking-wide,
  // wider, widest or none, in any order, at text-xs or inheriting its size. `text-eyebrow` carries
  // size, weight and tracking, so the role is one decision.
  //
  // Matched as a *set* of classes rather than a sequence. Three earlier versions of this rule
  // matched sequences and each one missed a spelling: first the ones without `tracking-`, then one
  // whose classes were in a different order, then `font-bold text-muted-foreground uppercase`,
  // where a colour sits between the weight and the transform. Ordering is not meaningful in a
  // class list, so the rule should not depend on it.
  for (const literal of quotedClassLists(sourceText)) {
    const tokens = new Set(literal.split(/\s+/))
    const hasWeight = ['font-bold', 'font-semibold', 'font-medium'].some(token => tokens.has(token))
    if (tokens.has('uppercase') && hasWeight) {
      errors.push(`${fileName}:1 Compose the eyebrow label with "text-eyebrow uppercase" instead of a size, weight and tracking by hand.`)
      break
    }
  }

  if (fileName !== 'src/lib/breakpoints.ts') {
    if (/\buseIsMobile\b/.test(sourceText)) {
      errors.push(`${fileName}:1 useIsMobile is obsolete; choose useSizeClass, useIsCompact, or useIsExpanded explicitly.`)
    }
    if (/\b(?:window\.)?innerWidth\s*(?:<|>|<=|>=)/.test(sourceText)) {
      errors.push(`${fileName}:1 Raw numeric viewport checks are not allowed; use the shared tier hooks.`)
    }
    if (/matchMedia\([^\n]*(?:min|max)-width/.test(sourceText)) {
      errors.push(`${fileName}:1 Raw width media queries are not allowed in TypeScript; use the shared tier contract.`)
    }
  }

  // The old form of this rule matched one exact spelling of the shell, so reordering the classes or
  // dropping the /92 from bg-card slipped past it -- which is how 39 hand-rolled copies accumulated.
  // Matching the `app-panel` marker itself catches every spelling, and is only possible now that
  // those copies are gone.
  if (fileName !== 'src/components/ui/panelStyles.ts' && /\bapp-panel\b/.test(sourceText)) {
    errors.push(`${fileName}:1 Use Panel, or compose panelClass/panelFromMediumClass from ui/panelStyles, instead of writing the panel shell by hand.`)
  }

  if (/calc\((?:96|160|164|216)px|bottom:\s*['"](?:96|160|164|216)px/.test(sourceText)) {
    errors.push(`${fileName}:1 Use --app-nav-height or --app-fab-offset instead of a hard-coded navigation offset.`)
  }

  const constants = stringConstants(sourceFile)
  const visit = node => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      // A Framer Motion element (`m.button`, `motion.input`) renders the same native control, so
      // the raw-element rules apply to it too.
      const tag = jsxTagName(node).replace(/^(?:m|motion)\./, '')

      if (tag === 'select') report(file, sourceFile, node, 'Use CustomSelect instead of native <select>.')
      if ((tag === 'input' || tag === 'textarea') && !CONTROL_IMPLEMENTATIONS.has(fileName)) {
        report(file, sourceFile, node, `Use the shared ${tag === 'textarea' ? 'Textarea' : 'Input'} primitive.`)
      }
      if ((tag === 'input' || tag === 'Input') && stringAttributeValue(node, 'type') === 'date') {
        report(file, sourceFile, node, 'Use DatePicker instead of a native date field.')
      }
      if (tag === 'form' && !attribute(node, 'noValidate')) {
        report(file, sourceFile, node, 'Submit forms must use noValidate and application validation.')
      }
      if (tag === 'button' && !RAW_BUTTON_IMPLEMENTATIONS.has(fileName)) {
        report(file, sourceFile, node, 'Use Button, IconButton, or InteractiveCard instead of a raw feature button.')
      }
      if (FOCUS_OWNING_PRIMITIVES.has(tag)
        && !fileName.startsWith('src/components/ui/')
        && !FOCUS_OVERRIDE_EXCEPTIONS.has(fileName)
        && FOCUS_SUPPRESSION.test(classNameLiterals(node, constants))) {
        report(file, sourceFile, node,
          `<${tag}> may not cancel its own focus treatment; remove the outline-none/ring-0 utility and let the primitive supply it.`)
      }

      if (tag === 'Button') {
        const variant = stringAttributeValue(node, 'variant')
        const size = stringAttributeValue(node, 'size')
        if (variant && !BUTTON_VARIANTS.has(variant)) {
          report(file, sourceFile, node, `Unsupported Button variant "${variant}"; use the canonical action hierarchy.`)
        }
        if (size && !BUTTON_SIZES.has(size)) {
          report(file, sourceFile, node, `Unsupported Button size "${size}"; use the shared control scale.`)
        }
        if (size !== 'icon' && variantValues(node).includes('tertiary') && !CHOICE_ROLES.has(stringAttributeValue(node, 'role'))
          && !STATES_OWN_SHAPE.test(classNameLiterals(node, constants))
          && (OVERLAY_FILES.has(file) || isInsideOverlay(node))) {
          report(file, sourceFile, node,
            'A labelled action in a sheet or popover reads as loose text when it is tertiary; use variant="secondary", or "destructive-outline" when it leads to a delete.')
        }
      }

      if (tag === 'FormField' && ts.isJsxOpeningElement(node) && !attribute(node, 'id')) {
        const element = node.parent
        const stray = []
        const scan = current => {
          if ((ts.isJsxOpeningElement(current) || ts.isJsxSelfClosingElement(current))
            && FORM_FIELD_CONTROLS.has(jsxTagName(current)) && attribute(current, 'id')) {
            stray.push(jsxTagName(current))
          }
          ts.forEachChild(current, scan)
        }
        if (ts.isJsxElement(element)) element.children.forEach(scan)
        if (stray.length > 0) {
          report(file, sourceFile, node,
            `FormField labels an id nothing adopts: <${stray[0]}> inside it sets its own id. Give the FormField that id so its <label for> resolves.`)
        }
      }

      if (tag === 'Button' || tag === 'IconButton') {
        const classes = classNameLiterals(node, constants)
        const size = stringAttributeValue(node, 'size') ?? (tag === 'IconButton' ? 'icon' : undefined)
        const variant = stringAttributeValue(node, 'variant') ?? (tag === 'IconButton' ? 'tertiary' : 'primary')

        if (size !== 'icon' && AUTHORED_BOX.test(classes) && !AUTHORED_PADDING.test(classes)) {
          report(file, sourceFile, node,
            'A control that sizes its own square box must use size="icon", the one size with no horizontal padding; otherwise the control scale\'s padding collapses its icon to nothing.')
        }

        if (IS_FULL_BLEED_OVERLAY.test(classes) && COVERS_ITS_HOST.test(classes) && !HOVER_TRANSPARENT.test(classes)) {
          report(file, sourceFile, node,
            'A control stretched over its host (absolute inset-0) must set hover:bg-transparent; its own hover fill paints over the content it covers.')
        }

        if (SAYS_TEXT_LEFT.test(classes) && !SAYS_JUSTIFY.test(classes) && !SAYS_BLOCK_FLOW.test(classes)) {
          report(file, sourceFile, node,
            'A left-aligned control must state its own justification (justify-start/between) or a block flow; the action default centres its content.')
        }

        const ownBackground = VARIANT_BACKGROUND[variant]
        for (const branch of classNameBranches(node, constants)) {
          const match = branch.match(AUTHORED_BACKGROUND)
          if (!match || HOVER_BACKGROUND.test(branch)) continue
          if (ownBackground && match[0].trim() === ownBackground) continue
          report(file, sourceFile, node,
            `Background "${match[0].trim()}" has no hover: pair, so the ${variant} variant's hover background replaces it under the pointer.`)
          break
        }
      }

      if ((tag === 'button' || tag === 'Button') && !LABEL_WRAPPED_BUTTON_EXCEPTIONS.has(fileName)) {
        for (let parent = node.parent; parent; parent = parent.parent) {
          const isLabelElement = (ts.isJsxElement(parent) && jsxTagName(parent.openingElement) === 'label')
          if (!isLabelElement) continue
          report(file, sourceFile, node,
            'A <button> inside <label> becomes the label\'s activation target, so clicks anywhere in the label toggle it. Use a <div> and give the real control an aria-label.')
          break
        }
      }
    }

    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const owner = node.expression.expression.getText(sourceFile)
      const method = node.expression.name.text
      if ((owner === 'window' || owner === 'globalThis') && ['alert', 'confirm', 'prompt'].includes(method)) {
        report(file, sourceFile, node, `Use the themed dialog system instead of ${owner}.${method}().`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  let themeText = sourceText
  for (const exception of THEME_EXCEPTIONS.get(fileName) ?? []) {
    themeText = themeText.replaceAll(exception, '')
  }
  const literalThemePattern = /\b(?:bg|text|border|shadow|ring|outline|fill|stroke)-(?:black|white)(?:\/\d+)?\b|#[\da-fA-F]{6}(?:[\da-fA-F]{2})?\b|rgba?\s*\(/g
  for (const match of themeText.matchAll(literalThemePattern)) {
    const prefix = themeText.slice(0, match.index)
    const line = prefix.split(/\r?\n/).length
    errors.push(`${fileName}:${line} Unapproved literal theme color "${match[0]}"; use a semantic token.`)
  }

  const unreadablePrimaryTextPattern = /\btext-primary(?!-)\b/g
  for (const match of sourceText.matchAll(unreadablePrimaryTextPattern)) {
    const prefix = sourceText.slice(0, match.index)
    const line = prefix.split(/\r?\n/).length
    errors.push(`${fileName}:${line} Unreadable accent utility "${match[0]}"; use text-accent-ink for text and icons.`)
  }

  const malformedOpacityPattern = /\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow)-[^\s'"`]+\/\d+\/\d+\b/g
  for (const match of sourceText.matchAll(malformedOpacityPattern)) {
    const prefix = sourceText.slice(0, match.index)
    const line = prefix.split(/\r?\n/).length
    errors.push(`${fileName}:${line} Malformed theme utility "${match[0]}"; use a single opacity modifier.`)
  }

  const paletteUtilityPattern = new RegExp(`\\b(?:bg|text|border|ring|outline|fill|stroke|from|via|to|shadow)-((?:${PALETTE_NAMES})-\\d{2,3})(?:/\\d+)?\\b`, 'g')
  for (const match of sourceText.matchAll(paletteUtilityPattern)) {
    if (THEME_CSS.includes(`--color-${match[1]}:`)) continue
    const prefix = sourceText.slice(0, match.index)
    const line = prefix.split(/\r?\n/).length
    errors.push(`${fileName}:${line} Unmapped palette utility "${match[0]}"; map it to a Lumen theme token in src/index.css.`)
  }

  const ledgerUtilityPattern = /\b(?:bg|text|border|ring|outline|fill|stroke)-ledger-[^\s'"`]+\b/g
  for (const match of sourceText.matchAll(ledgerUtilityPattern)) {
    const prefix = sourceText.slice(0, match.index)
    const line = prefix.split(/\r?\n/).length
    errors.push(`${fileName}:${line} Invalid utility "${match[0]}"; use mapped theme color tokens (e.g. purple-500) instead of raw CSS variable names.`)
  }
}

if (errors.length) {
  console.error(`Design-system audit failed with ${errors.length} issue(s):\n${errors.map(error => `- ${error}`).join('\n')}`)
  process.exit(1)
}

console.log('Design-system audit passed.')
