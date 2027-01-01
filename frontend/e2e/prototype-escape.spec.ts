import { expect, test } from '@playwright/test';
import { pageStates } from './page-states';
import { laptop } from './screens';

const DIALOG = '[aria-modal="true"]';
const FIELD = /^\[aria-label=/;
const WITHOUT_MANAGER = /^(designs|projects|settings|statistics)/;

const closing = pageStates.flatMap(({ name, route, open, modal, closesOnEscape = modal ? DIALOG : undefined }) =>
  closesOnEscape ? [{ name, route, open, closes: closesOnEscape }] : [],
);

test('the list of page states has overlays to check', () => {
  expect(closing.length).toBeGreaterThan(10);
});

for (const { name, route, open, closes } of closing) {
  const overManager = open !== undefined && !WITHOUT_MANAGER.test(route);
  test(`${name}: Escape closes it${overManager ? ' and leaves the manager open' : ''}`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.addInitScript(() => window.sessionStorage.setItem('nightdokk:manager-window', '{"width":320,"height":320}'));
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const manager = page.getByRole('dialog', { name: / (Manager|lead)$/ });
    if (overManager) {
      await page.getByRole('button', { name: /^Open .* (Manager|lead)$/ }).click();
      await expect(manager).toBeVisible();
    }
    await page.evaluate(() => {
      document.addEventListener(
        'click',
        (event) => {
          if (event.target instanceof Element) event.target.closest('button')?.setAttribute('data-test-opener', '');
        },
        { capture: true, once: true },
      );
    });
    await open?.(page);
    const overlay = page.locator(closes);
    await expect(overlay).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(manager).toHaveCount(overManager ? 1 : 0);
    if (open && !FIELD.test(closes)) await expect(page.locator('[data-test-opener]')).toBeFocused();
    if (!overManager) return;
    await page.keyboard.press('Escape');
    await expect(manager, 'the next Escape closes the manager').toHaveCount(0);
  });
}
