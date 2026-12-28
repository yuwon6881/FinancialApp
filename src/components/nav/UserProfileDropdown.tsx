import React, { useEffect, useRef, useState } from 'react'
import type { AppTab } from '../../types'
import type { SensitivePreferenceStatus } from '../../app/useAppPreferences'
import { cn } from '../../lib/utils'
import { AccountTrigger } from './AccountTrigger'
import type { UserProfileMenu } from './UserProfileMenu'

export interface UserProfileDropdownProps {
  username: string
  onTabChange: (tab: AppTab) => void
  hideSensitive: boolean
  sensitivePreferenceStatus: SensitivePreferenceStatus
  onToggleHideSensitive: () => void
  darkMode: boolean
  onToggleDarkMode: () => void
  onLogout: () => void
  /**
   * `avatar` is the round trigger for the phone top bar. `row` is the sidebar footer: avatar, name
   * and a disclosure mark, collapsing to the avatar alone on the icon rail.
   */
  trigger?: 'avatar' | 'row'
  align?: 'start' | 'end'
  side?: 'top' | 'bottom'
}

let loadedMenu: typeof UserProfileMenu | undefined

/**
 * The menu is the only thing in the app that needs Radix, which was a tenth of what a phone had to
 * download before it could draw anything. So the button comes first and the menu right behind it. A
 * press in between is kept and opens the menu when it lands; if it never does, the next press tries again.
 */
export const UserProfileDropdown: React.FC<UserProfileDropdownProps> = props => {
  const { username, trigger = 'avatar' } = props
  const [Menu, setMenu] = useState(() => loadedMenu)
  const [presses, setPresses] = useState(0)
  const [hadFocus, setHadFocus] = useState(false)
  const button = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (Menu) return
    let current = true
    void import('./UserProfileMenu').then(module => {
      loadedMenu = module.UserProfileMenu
      if (!current) return
      setHadFocus(button.current !== null && document.activeElement === button.current)
      setMenu(() => module.UserProfileMenu)
    }).catch(() => { /* The button stays, and its next press asks again. */ })
    return () => { current = false }
  }, [Menu, presses])

  return (
    <div className={cn('shrink-0', trigger === 'row' && 'w-full')}>
      {Menu ? <Menu {...props} defaultOpen={presses > 0} takeFocus={hadFocus} /> : (
        <AccountTrigger
          ref={button}
          username={username}
          kind={trigger}
          aria-haspopup="menu"
          aria-expanded={false}
          aria-busy={presses > 0 || undefined}
          onClick={() => setPresses(count => count + 1)}
        />
      )}
    </div>
  )
}
