import type { ReactNode } from 'react'

/**
 * A page's save or continue actions, kept in reach while the page scrolls: above the tab bar on a
 * phone, at the foot of the window elsewhere. One line says where things stand; the actions sit on
 * the trailing edge. A page mounts it only while there is something to act on.
 */
export function StickyActionBar({ message, children }: { message: ReactNode; children: ReactNode }) {
  return (
    <div className="glass-surface sticky bottom-[calc(88px+env(safe-area-inset-bottom,0px))] z-20 flex items-center gap-2 rounded-full p-2 pl-5 shadow-(--app-shadow-overlay) animate-in fade-in duration-150 sm:bottom-4">
      <span role="status" className="min-w-0 flex-1 truncate text-label font-medium text-foreground">{message}</span>
      {children}
    </div>
  )
}
