import { expect, test } from '@playwright/test';
import { hud, setZoom, stats, tickOf, watchErrors } from './helpers.ts';

// The page is served with the headers of packages/app/public/_headers (vite preview reads that
// file). A session that paints, exports a log and starts a new world must not trip the
// Content-Security-Policy: no `securitypolicyviolation` event and no console error.

test('strict CSP and isolation headers are served', async ({ page }) => {
  const response = await page.goto('/');
  const h = response?.headers() ?? {};
  expect(h['content-security-policy']).toContain("default-src 'self'");
  expect(h['content-security-policy']).toContain("script-src 'self'");
  expect(h['content-security-policy-report-only']).toBeUndefined();
  expect(h['cross-origin-embedder-policy']).toBe('require-corp');
  expect(h['permissions-policy']).toContain('camera=()');
  expect(h['x-content-type-options']).toBe('nosniff');
});

test('a session that paints, exports a log and starts a new world has no CSP violations', async ({
  page,
}) => {
  const violations: string[] = [];
  await page.exposeFunction('__reportCsp', (text: string) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (globalThis as unknown as { __reportCsp(t: string): Promise<void> }).__reportCsp(
        `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
      );
    });
  });
  const errors = watchErrors(page);
  await page.goto('/?ants=20');
  await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
  await page.keyboard.press('b');
  await setZoom(page, 8);
  await page.mouse.move(500, 300);
  await page.mouse.down();
  await page.mouse.move(700, 340, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await stats(page)).brushAcks).toBeGreaterThan(0);
  await page.locator('#btn-debug-toggle').click();
  await expect.poll(() => hud(page, 'chunks')).not.toBe('0');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#btn-export-log').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.flg$/);
  await page.locator('#world-seed').fill('9');
  await page.locator('#btn-new-world').click();
  await expect(page).toHaveURL(/seed=9/);
  await expect.poll(() => tickOf(page), { timeout: 10_000 }).toBeGreaterThan(1);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});
