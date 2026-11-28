import { expect, test } from '@playwright/test';

test('page is cross-origin isolated and SharedArrayBuffer exists', async ({ page }) => {
  await page.goto('/');
  const state = await page.evaluate(() => ({
    isolated: crossOriginIsolated,
    sab: typeof SharedArrayBuffer !== 'undefined',
  }));
  expect(state.isolated).toBe(true);
  expect(state.sab).toBe(true);
  await expect(page.locator('#coi')).toHaveText('true');
});
