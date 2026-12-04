import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test('personal API tokens can be created and revoked in Settings', async ({ page }) => {
  await establishSession(page);
  await mockApi(page);
  let saved = false;
  const summary = { id: 'test-token', name: 'Muse browser test', canAddInvestmentActivity: true, createdAt: '2026-12-04T00:00:00Z', expiresAt: null, lastUsedAt: null };
  await page.route('**/api/personal-api-tokens', async route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ name: summary.name, canAddInvestmentActivity: true, expiresInDays: 90, password: 'test-password' });
      saved = true;
      await route.fulfill({ status: 201, json: { ...summary, secret: 'fin_pat_' + 'a'.repeat(64) } });
    } else {
      await route.fulfill({ json: saved ? [summary] : [] });
    }
  });
  await page.route('**/api/personal-api-tokens/test-token', async route => {
    saved = false;
    await route.fulfill({ status: 204 });
  });
  await page.goto('/settings', { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Security & devices' }).click();
  await page.getByRole('button', { name: 'Personal API tokens' }).click();
  const name = 'Muse browser test';
  await page.getByRole('textbox', { name: 'Token name' }).fill(name);
  // Access is a switch, and the password is asked for only once the token is submitted.
  const panel = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Personal API tokens' }) });
  await expect(panel.getByRole('checkbox')).toHaveCount(0);
  await expect(panel.getByRole('link')).toHaveCount(0);
  await page.getByRole('switch', { name: 'Allow adding investment activity' }).click();
  const create = page.getByRole('button', { name: 'Create token' });
  // Wait for the panel to finish opening, then centre the button clear of the phone dock.
  await create.click({ trial: true });
  await create.evaluate(element => element.scrollIntoView({ block: 'center' }));
  expect(await create.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width > 0 && rect.height >= (innerWidth < 1024 ? 44 : 34) && !!hit && element.contains(hit);
  })).toBe(true);
  await create.click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Password').fill('test-password');
  await sheet.getByRole('button', { name: 'Create token' }).click();
  const secret = page.getByRole('textbox', { name: 'Token', exact: true });
  await expect(secret).toHaveValue(/fin_pat_[a-f0-9]{64}/);
  await expect(page.getByRole('textbox', { name: 'API specification link' })).toHaveValue(/\/personal-api\/openapi\.json$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByRole('heading', { name: /is ready/ }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('token-created.png') });
  // Collapsing the panel keeps the new token on screen until it is dismissed.
  await page.getByRole('button', { name: 'Personal API tokens' }).click();
  await page.getByRole('button', { name: 'Personal API tokens' }).click();
  await expect(secret).toHaveValue(/fin_pat_/);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(secret).toHaveCount(0);
  await expect(page.getByText('Can record investments', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Revoke ' + name }).click();
  await page.getByRole('button', { name: 'Confirm revoke ' + name }).click();
  await expect(page.getByRole('textbox', { name: 'Token name' })).toBeVisible();
});
