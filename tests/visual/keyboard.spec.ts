import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date('2026-07-30T10:00:00+08:00'))
  await establishSession(page)
  await mockApi(page)
})

test('quick add and global search restore focus after Escape', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  const quickAdd = page.getByRole('button', { name: 'Quick add', exact: true })
  await quickAdd.focus()
  await quickAdd.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Quick add' })
  await expect(sheet.getByRole('menu', { name: 'Quick actions' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(quickAdd).toBeFocused()

  await quickAdd.press('Enter')
  await sheet.getByRole('menuitem', { name: /Search/ }).press('Enter')
  const search = page.getByRole('combobox', { name: 'Search query' })
  await expect(search).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
})

test('the search shortcut opens and closes search, and a setting opens on its own section', async ({ page }) => {
  await page.goto('/dashboard', { waitUntil: 'domcontentloaded' })
  await expect(page.getByRole('button', { name: 'Quick add', exact: true })).toBeVisible()
  const search = page.getByRole('combobox', { name: 'Search query' })
  await page.keyboard.press('Control+k')
  await expect(search).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(search).toBeHidden()

  await page.keyboard.press('Control+k')
  await search.fill('password')
  await search.press('Enter')
  await expect(page).toHaveURL(/\/settings\?(?:.*&)?section=security/)
  await expect(page.getByRole('tab', { name: 'Security & devices' })).toHaveAttribute('aria-selected', 'true')
})
