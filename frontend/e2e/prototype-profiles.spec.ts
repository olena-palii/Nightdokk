import { expect, test, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape } from './screens';

const PROFILES = ['Standard', 'Low cost', 'Double review'];

async function open(page: Page, hash: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html#/${hash}`);
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const { width, height } of [laptop, tabletLandscape, phone]) {
  test(`every run in the list shows its profile at ${String(width)}x${String(height)}`, async ({ page }) => {
    for (const { hash, expected } of [
      { hash: 'agents/orchestrators', expected: { 'run-102': 'Standard', 'run-107': 'Double review', 'run-109': 'Low cost' } },
      { hash: 'agents/requests/run-104/chat', expected: { 'run-104': 'Standard', 'run-106': 'Double review' } },
      { hash: 'agents/done', expected: { 'run-061': 'Standard', 'run-076': 'Double review', 'run-086': 'Low cost' } },
    ]) {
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
      for (const [id, profile] of Object.entries(expected)) {
        await expect(rows.filter({ hasText: id }).getByTitle('Orchestrator profile')).toHaveText(profile);
      }
    }
  });
}

test('the profile cards stay under 430px with a full-size radar on a laptop', async ({ page }) => {
  await open(page, 'statistics/efficiency', laptop.width, laptop.height);
  for (const profile of PROFILES) {
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: profile, exact: true }) });
    await expect(card).toBeVisible();
    expect((await card.boundingBox())?.height).toBeLessThanOrEqual(430);
    expect((await card.getByRole('img', { name: `${profile}'s shares, in percent` }).boundingBox())?.width).toBe(256);
  }
});
