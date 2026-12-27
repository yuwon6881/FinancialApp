/** Ctrl+K, or ⌘K. With Shift or Alt it is some other shortcut, usually the browser's own. */
export const isSearchShortcut = (event: KeyboardEvent): boolean =>
  (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k'
