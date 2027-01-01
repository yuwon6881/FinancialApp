import { cn } from '../../lib/utils'
import { Z_LAYERS } from '../../lib/zLayers'

/**
 * The scrim and the panel, for search itself and for the shell that stands in while it arrives. One
 * copy, because any difference between the two shows as a jump when one replaces the other.
 *
 * On a phone the panel starts near the top, where the keyboard leaves it the most room, and the
 * page behind is not blurred: that costs a repaint of the whole screen on every frame of the fade.
 */
export const searchScrimClass = `fixed inset-0 ${Z_LAYERS.search} flex items-start justify-center bg-(--app-scrim) px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-24 sm:backdrop-blur-[2px]`

// Capped against --app-vvh, not vh: vh does not shrink for the on-screen keyboard, and this panel
// is opened by typing, so the keyboard is always up on a phone.
// Wider from the expanded tier up: a 36rem palette on a desktop screen left a result row mostly
// empty space between its description and its amount, and the surrounding page was three times the
// width of the panel searching it.
export const searchPanelClass = 'flex w-full max-w-xl flex-col overflow-hidden rounded-panel border border-border/70 bg-popover shadow-(--app-shadow-overlay) max-h-[calc(var(--app-vvh,100dvh)-1.5rem-env(safe-area-inset-top,0px))] sm:max-h-[min(80vh,calc(var(--app-vvh,100dvh)-7rem))] lg:max-w-2xl'

/** Every row the arrows can stand on, results or not, so the one that is picked looks the same. */
export const searchRowClass = (isActive: boolean): string => cn(
  // The margin leaves room for the heading above a group's first row when the arrows bring it in.
  'w-full scroll-mt-10 scroll-mb-2 cursor-pointer justify-start gap-3 rounded-xl border border-transparent px-3 py-2 text-left transition-colors duration-100',
  isActive ? 'bg-surface-2 hover:bg-surface-2 dark:bg-surface-3 dark:hover:bg-surface-3' : 'hover:bg-surface-2/60',
)

/** Stable per-row DOM id, so `aria-activedescendant` can name the active option. */
export const searchOptionId = (index: number): string => `global-search-option-${index}`
