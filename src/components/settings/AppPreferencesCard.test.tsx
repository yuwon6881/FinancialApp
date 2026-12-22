import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppPreferencesCard } from './AppPreferencesCard'

const props = {
  darkMode: true, darkModeSyncing: false, darkModePending: false,
  hideSensitive: false, hideSensitiveSyncing: false, hideSensitivePending: false,
  onSetTheme: vi.fn(), onToggleHideSensitive: vi.fn(), onClearLocalFinancialData: vi.fn(),
}

describe('AppPreferencesCard', () => {
  it('names each control and keeps the theme select as wide as its box', () => {
    render(<AppPreferencesCard {...props} themePreference={null} />)
    const card = within(screen.getByRole('region', { name: 'App Preferences' }))
    const theme = card.getByRole('combobox', { name: 'Theme' })
    expect(theme.textContent).toContain('System')
    // A content-width select left a gap between it and the edge the switch below ends on.
    expect(theme.parentElement?.className).toContain('w-full')
    expect(card.getByRole('switch', { name: 'Sensitive mode' })).toBeTruthy()
    expect(card.getByRole('button', { name: 'Clear local data' })).toBeTruthy()
  })

  it('locks the privacy switch until the saved setting is known', () => {
    render(<AppPreferencesCard {...props} sensitivePreferenceStatus="pending" />)
    expect(screen.getByRole('switch', { name: 'Sensitive mode, checking privacy settings' })).toHaveProperty('disabled', true)
  })
})
