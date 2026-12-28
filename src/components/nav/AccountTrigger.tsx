import React from 'react'
import { ChevronsUpDown } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'

const getInitials = (name: string) => {
  if (!name) return 'U'
  const parts = name.trim().split(/\s+/)
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase()
  return (parts[0][0] + (parts[1]?.[0] || '')).toUpperCase()
}

/** The account monogram: Iris in both themes, so "you" reads the same everywhere. */
export const Avatar: React.FC<{ username: string; className?: string }> = ({ username, className }) => (
  <span
    aria-hidden="true"
    className={cn('grid size-8 shrink-0 place-items-center rounded-full bg-primary text-caption font-semibold text-primary-foreground', className)}
  >
    {getInitials(username)}
  </span>
)

interface AccountTriggerProps extends React.ComponentProps<typeof Button> {
  username: string
  kind: 'avatar' | 'row'
}

/** The button alone, so it can be drawn before the menu it opens has arrived. */
export const AccountTrigger: React.FC<AccountTriggerProps> = ({ username, kind, className, ...button }) => (
  <Button
    variant="tertiary"
    size={kind === 'avatar' ? 'icon' : 'md'}
    aria-label="Account menu"
    title="Account menu"
    className={cn(
      'flex border-0',
      // The round avatar presses in; the full-width sidebar row does not (see Sidebar).
      kind === 'row' && 'min-h-11 w-full gap-2.5 rounded-xl px-2 active:scale-100 lg:min-h-11 lg:justify-start',
      className,
    )}
    {...button}
  >
    <Avatar username={username} className="size-8" />
    {kind === 'row' && (
      <>
        <span className="hidden min-w-0 flex-1 truncate text-left text-body font-medium text-foreground lg:block">{username || 'Account'}</span>
        <ChevronsUpDown className="hidden size-4 shrink-0 text-muted-foreground lg:block" aria-hidden="true" />
      </>
    )}
  </Button>
)
