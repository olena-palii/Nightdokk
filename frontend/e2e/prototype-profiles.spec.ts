import { expect, test, type Page } from '@playwright/test';

const PROFILES = ['default', 'low-cost', 'double-review'];

async function open(page: Page, hash: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html#/${hash}`);
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const [width, height] of [
  [1440, 900],
  [1024, 768],
  [390, 844],
] as const) {
  test(`every run in the list shows its profile at ${String(width)}x${String(height)}`, async ({ page }) => {
    for (const hash of ['agents/orchestrators', 'agents/requests/run-104/chat', 'agents/done']) {
      if (hash.includes('/run-') && width < 1024) continue;
      await open(page, hash, width, height);
      const rows = page
        .getByRole('tabpanel', { name: 'Run list' })
        .locator('tbody tr')
        .filter({ has: page.getByRole('cell') });
      await expect(rows.first()).toBeVisible();
      const count = await rows.count();
      const shown = rows.getByTitle('Orchestrator profile');
      await expect(shown).toHaveCount(count);
      for (const label of await shown.all()) {
        await expect(label).toBeVisible();
        expect(PROFILES).toContain(await label.textContent());
      }
    }
  });
}

test('the profile cards stay under 430px with a full-size radar at 1440x900', async ({ page }) => {
  await open(page, 'statistics/efficiency', 1440, 900);
  for (const profile of PROFILES) {
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: profile, exact: true }) });
    await expect(card).toBeVisible();
    expect((await card.boundingBox())?.height).toBeLessThanOrEqual(430);
    expect((await card.getByRole('img', { name: `${profile}'s shares, in percent` }).boundingBox())?.width).toBe(256);
  }
});
