import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { UserProfileDropdownProps } from './UserProfileDropdown'

const props: UserProfileDropdownProps = {
  username: 'Test User',
  onTabChange: vi.fn(),
  hideSensitive: false,
  sensitivePreferenceStatus: 'resolved',
  onToggleHideSensitive: vi.fn(),
  darkMode: false,
  onToggleDarkMode: vi.fn(),
  onLogout: vi.fn(),
}

// Each test starts as a fresh launch, where the menu has not been fetched.
const launch = async () => {
  vi.resetModules()
  return (await import('./UserProfileDropdown')).UserProfileDropdown
}
const trigger = () => screen.getByRole('button', { name: 'Account menu' })

afterEach(() => { vi.doUnmock('./UserProfileMenu') })

it('keeps a press made before the menu arrived and opens with it', async () => {
  const UserProfileDropdown = await launch()
  render(<UserProfileDropdown {...props} />)
  expect(trigger().getAttribute('aria-expanded')).toBe('false')

  fireEvent.click(trigger())
  expect(screen.queryByRole('menu')).toBeNull()
  expect(await screen.findByRole('menuitem', { name: 'Logout' })).toBeTruthy()
})

it('stays closed, and keeps the focus on the button, when nothing was pressed', async () => {
  const UserProfileDropdown = await launch()
  render(<UserProfileDropdown {...props} />)
  const early = trigger()
  early.focus()

  await vi.waitFor(() => expect(trigger()).not.toBe(early))
  expect(screen.queryByRole('menu')).toBeNull()
  expect(document.activeElement).toBe(trigger())

  fireEvent.pointerDown(trigger(), { button: 0 })
  expect(screen.getByRole('menu')).toBeTruthy()
})

it('keeps the button and asks again on the next press when the menu cannot be fetched', async () => {
  let reachable = false
  vi.doMock('./UserProfileMenu', async importOriginal => {
    if (!reachable) throw new Error('Failed to fetch dynamically imported module')
    return importOriginal()
  })
  const UserProfileDropdown = await launch()
  render(<UserProfileDropdown {...props} />)
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
  expect(trigger()).toBeTruthy()

  reachable = true
  fireEvent.click(trigger())
  expect(await screen.findByRole('menu')).toBeTruthy()
})
