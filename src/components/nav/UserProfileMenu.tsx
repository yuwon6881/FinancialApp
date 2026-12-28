import React, { useEffect, useRef } from 'react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Settings,
  Eye,
  EyeOff,
  Sun,
  Moon,
  LogOut,
  Loader2,
} from 'lucide-react'
import { cn } from '../../lib/utils'
import { AccountTrigger, Avatar } from './AccountTrigger'
import type { UserProfileDropdownProps } from './UserProfileDropdown'

const ITEM = 'flex min-h-11 items-center gap-2.5 text-body cursor-pointer text-foreground lg:min-h-9'

export interface UserProfileMenuProps extends UserProfileDropdownProps {
  /** The reader pressed the button before this arrived. */
  defaultOpen: boolean
  /** The button this one replaces had the focus. */
  takeFocus: boolean
}

export const UserProfileMenu: React.FC<UserProfileMenuProps> = ({
  username,
  onTabChange,
  hideSensitive,
  sensitivePreferenceStatus,
  onToggleHideSensitive,
  darkMode,
  onToggleDarkMode,
  onLogout,
  trigger = 'avatar',
  align = 'end',
  side = 'bottom',
  defaultOpen,
  takeFocus,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const takesFocus = useRef(takeFocus && !defaultOpen)
  useEffect(() => {
    if (takesFocus.current) triggerRef.current?.focus()
    takesFocus.current = false
  }, [])
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
      <DropdownMenuTrigger asChild>
        <AccountTrigger ref={triggerRef} username={username} kind={trigger} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side={side} sideOffset={8} className="z-[60] min-w-56">
        <div className="flex items-center gap-2.5 px-2.5 py-2">
          <Avatar username={username} />
          <div className="min-w-0">
            <p className="truncate text-body font-semibold text-foreground">{username || 'User'}</p>
            <p className="text-caption text-muted-foreground">Signed in</p>
          </div>
        </div>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={() => onTabChange('settings')} className={ITEM}>
          <Settings className="size-4 text-muted-foreground" />
          <span>Settings</span>
        </DropdownMenuItem>

        <DropdownMenuItem
          onSelect={sensitivePreferenceStatus === 'resolved' ? onToggleHideSensitive : undefined}
          disabled={sensitivePreferenceStatus !== 'resolved'}
          className={cn(ITEM, 'disabled:cursor-not-allowed')}
        >
          {sensitivePreferenceStatus === 'pending'
            ? <Loader2 className="size-4 animate-spin text-muted-foreground" />
            : hideSensitive
              ? <Eye className="size-4 text-muted-foreground" />
              : <EyeOff className="size-4 text-muted-foreground" />}
          <span>
            {sensitivePreferenceStatus === 'pending'
              ? 'Checking Privacy Settings'
              : sensitivePreferenceStatus === 'unavailable'
                ? 'Privacy Setting Unavailable'
                : hideSensitive ? 'Show Sensitive' : 'Hide Sensitive'}
          </span>
        </DropdownMenuItem>

        <DropdownMenuItem onSelect={onToggleDarkMode} className={ITEM}>
          {darkMode ? <Sun className="size-4 text-muted-foreground" /> : <Moon className="size-4 text-muted-foreground" />}
          <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuItem onSelect={onLogout} className={cn(ITEM, 'text-destructive focus:text-destructive')}>
          <LogOut className="size-4" /> Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
