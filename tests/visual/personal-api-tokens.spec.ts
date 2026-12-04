import { expect, test } from '@playwright/test'
import { establishSession, mockApi } from './visualTestSupport'

test('personal API tokens can be created and revoked in Settings', async ({ page }) => {
  await establishSession(page);
  await mockApi(page);
  let saved = false;
  const summary = { id: 'test-token', name: 'Muse browser test', canAddInvestmentActivity: true, createdAt: '2026-12-04T00:00:00Z', expiresAt: null, lastUsedAt: null };
  await page.route('**/api/personal-api-tokens', async route => {
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON()).toMatchObject({ name: summary.name, canAddInvestmentActivity: true, expiresInDays: 90 });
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
  const details = page.getByRole('textbox', { name: 'Token name' });
  await details.fill(name);
  await page.getByLabel('Account password').fill('test-password');
  await page.getByRole('checkbox', { name: 'Allow adding investment activity' }).check();
  const create = page.getByRole('button', { name: 'Create token' });
  await create.scrollIntoViewIfNeeded();
  expect(await create.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return rect.width > 0 && rect.height >= (innerWidth < 1024 ? 44 : 34) && !!hit && element.contains(hit);
  })).toBe(true);
  await create.click();
  const secret = page.getByRole('textbox', { name: 'New personal API token' });
  await expect(secret).toHaveValue(/fin_pat_[a-f0-9]{64}/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(secret).toHaveCount(0);
  await expect(page.getByText('Read and add investment activity', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Revoke ' + name }).click();
  await page.getByRole('button', { name: 'Confirm revoke ' + name }).click();
  await expect(page.getByText('No active tokens.', { exact: true })).toBeVisible();
});
