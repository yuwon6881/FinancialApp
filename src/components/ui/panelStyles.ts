/**
 * Panel surface classes, kept beside `Panel.tsx` rather than inside it so the component file only
 * exports a component (see the `react-refresh/only-export-components` rule) and so a plain wrapper
 * can compose the same shell without becoming a `Panel` element. Same split as `controlStyles.ts`.
 */

/**
 * The Lumen card: an opaque surface one luminance step above the canvas, outlined by a hairline.
 * Night carries no drop shadow (depth is luminance); Day adds a whisper of one through `app-panel`.
 */
export const panelClass = 'app-panel rounded-panel border border-border/70 bg-card'

export const panelVariantClasses = {
  default: panelClass,
  subtle: 'rounded-panel border border-transparent bg-surface-2/70',
  dashed: 'rounded-panel border border-dashed border-border bg-transparent',
} as const

export const panelPaddingClasses = {
  none: '',
  compact: 'p-4',
  default: 'p-4 sm:p-5',
  spacious: 'p-5 sm:p-6',
} as const

/**
 * Pins a sheet's actions to its visible bottom edge, so saving stays in reach while the form above
 * scrolls. Sticky offsets count from inside the sheet's padding, so the negative bottom and margin
 * match that padding and the bar meets the sheet's edge with nothing scrolling beneath it. The
 * compact sheet pads 1.25rem plus the home-indicator inset (index.css .sheet-panel); the bar takes
 * that inset back as its own padding so its buttons stay clear of it.
 */
export const stickySheetFooterClass = [
  'sticky z-10 border-t border-border/60 bg-popover -mx-4 px-4 pt-4',
  'bottom-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] mb-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]',
  'sm:-bottom-6 sm:-mb-6 sm:-mx-6 sm:px-6 sm:py-5',
].join(' ')

/**
 * Border tint for a panel that carries a state rather than plain content: an exception card, a
 * shortfall warning, a retention notice. It sets the border, and for `info` the surface too, and
 * nothing else -- shadow and padding stay the caller's decision because the notice panels that
 * predate this do not agree on either, and folding them in would change what they render.
 *
 * Compose it under `panelClass`, which it overrides last-wins:
 * `cn(panelClass, PANEL_TONES.warning, 'p-4 shadow-xs sm:p-5')`.
 */
export const PANEL_TONES = {
  default: '',
  /** Something needs attention but nothing has gone wrong yet. */
  warning: 'border-amber-500/25',
  /** A limit is already exceeded or a payment is already short. */
  urgent: 'border-orange-500/30',
  /** Neutral explanation of state the reader did not ask about. */
  info: 'border-primary/20 bg-primary/5',
} as const

export type PanelTone = keyof typeof PANEL_TONES

/**
 * A section that reads as plain content on a compact screen and becomes a card from the medium
 * tier upward, so a phone does not pay for a border and padding it has no room for. Three list
 * sections had spelled this out identically; it carries its own padding, which is why it is a
 * class constant rather than a variant the `padding` prop would fight with.
 */
export const panelFromMediumClass =
  'app-panel rounded-none border-0 bg-transparent p-0 shadow-none sm:rounded-panel sm:border sm:border-border/70 sm:bg-card sm:p-5'
