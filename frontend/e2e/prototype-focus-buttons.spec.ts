import { expect, test, type Locator, type Page } from '@playwright/test';
import { settle } from './back';
import { designs, showDesign } from './designs';
import { laptop, screens } from './screens';

const enter = (page: Page) => page.getByRole('button', { name: 'Enter focus mode' });
const exit = (page: Page) => page.getByRole('button', { name: 'Exit focus mode' });
const manager = (page: Page) => page.getByRole('button', { name: /^Open .* Manager$/ });

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('Not on the screen');
  return bounds;
}

const headedRoutes = [
  'inbox',
  'agents/orchestrators',
  'sessions/active',
  'stages',
  'library',
  'boards/brd-1',
  'projects',
  'docs',
  'statistics/history',
  'blind-tests',
  'issues/issues',
  'issues/tags',
  'experiments',
  'settings',
];

for (const screen of screens) {
  test.describe(`at ${String(screen.width)}x${String(screen.height)}`, () => {
    test.use({ viewport: screen });

    for (const route of ['agents/orchestrators', 'inbox', 'run/run-105/chat', 'boards/brd-1']) {
      test(`the manager button keeps its place in focus mode on ${route}`, async ({ page }) => {
        await page.goto(`/prototype.html#/${route}`);
        for (const design of designs) {
          await showDesign(page, design);
          const before = await box(manager(page));
          await enter(page).click();
          await expect(page.getByRole('banner')).toBeHidden();
          const after = await box(manager(page));
          expect(after.x + after.width, design).toBe(before.x + before.width);
          await exit(page).click();
        }
      });
    }

    test('the full view of a run has its focus button at the top right, in the row with the way back', async ({ page }) => {
      await page.goto('/prototype.html#/run/run-105/chat');
      const back = page.getByRole('button', { name: '← Back to Agents' });
      for (const design of designs) {
        await showDesign(page, design);
        for (const toggle of [enter(page), exit(page)]) {
          const button = await box(toggle);
          const way = await box(back);
          const view = await box(page.locator('.run-full-view'));
          expect(button.x + button.width, design).toBeCloseTo(view.x + view.width, 0);
          expect(button.y + button.height / 2, design).toBeCloseTo(way.y + way.height / 2, 0);
          await toggle.click();
        }
      }
    });

    for (const route of headedRoutes) {
      test(`the focus button stays at the top right of the page head on ${route}`, async ({ page }) => {
        await page.goto(`/prototype.html#/${route}`);
        for (const design of designs) {
          await showDesign(page, design);
          await settle(page);
          for (const toggle of [enter(page), exit(page)]) {
            const button = await box(toggle);
            const head = await box(page.locator('.page-head'));
            expect(button.x + button.width, design).toBeCloseTo(head.x + head.width, 0);
            const title = await box(page.locator('.page-head > div:first-child'));
            expect(button.y + button.height / 2, design).toBeCloseTo(title.y + title.height / 2, 0);
            await toggle.click();
          }
        }
      });
    }
  });
}

test.describe('an expanded note', () => {
  test.use({ viewport: laptop });

  test('has no other exit button than its own, and Escape still leaves', async ({ page }) => {
    await page.goto('/prototype.html#/knowledge');
    await page.getByRole('button', { name: 'Expand' }).last().click();
    await expect(page.getByRole('banner')).toBeHidden();
    for (const design of designs) {
      await showDesign(page, design);
      await expect(exit(page), design).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('banner')).toBeVisible();
  });
});
