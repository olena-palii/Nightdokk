import { expect, test, type Page } from '@playwright/test';
import { laptop } from './screens';

const PROFILES = ['Standard', 'Low cost', 'Double review'];

async function open(page: Page, hash: string, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto(`/prototype.html#/${hash}`);
  await expect(page.locator('main:visible')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

test('the profile cards stay under 430px with a full-size radar on a laptop', async ({ page }) => {
  await open(page, 'statistics/profiles', laptop.width, laptop.height);
  for (const profile of PROFILES) {
    const card = page.getByRole('article').filter({ has: page.getByRole('heading', { name: profile, exact: true }) });
    await expect(card).toBeVisible();
    expect((await card.boundingBox())?.height).toBeLessThanOrEqual(430);
    expect((await card.getByRole('img', { name: `${profile}'s shares, in percent` }).boundingBox())?.width).toBe(256);
  }
});
