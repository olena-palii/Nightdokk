import { expect, test, type Page } from '@playwright/test';
import { pageStates } from './page-states';
import { laptop } from './screens';

const dialogs = pageStates.filter(({ modal }) => modal);

async function rememberOpener(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.addEventListener(
      'click',
      (event) => {
        if (event.target instanceof Element) event.target.closest('button')?.setAttribute('data-test-opener', '');
      },
      { capture: true, once: true },
    );
  });
}

test('the list of page states has dialogs to check', () => {
  expect(dialogs.length).toBeGreaterThan(5);
});

for (const { name, route, open } of dialogs) {
  test(`${name}: the dialog keeps the focus and gives it back`, async ({ page }) => {
    await page.setViewportSize(laptop);
    await page.goto(`/prototype.html#/${route}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    if (open) await rememberOpener(page);
    await open?.(page);
    const dialog = page.locator('[aria-modal="true"]');
    await expect(dialog).toBeVisible();
    const focusInside = page.locator('[aria-modal="true"]:focus, [aria-modal="true"] :focus');
    await expect(focusInside, 'the open dialog has the focus').toHaveCount(1);

    const search = dialog.getByRole('searchbox');
    if ((await search.count()) > 0) await search.fill('rocket');
    const close = dialog.getByRole('button', { name: 'Close dialog' });
    await close.focus();
    await page.keyboard.press('Shift+Tab');
    await expect(focusInside, 'Shift+Tab on the first button stays in the dialog').toHaveCount(1);
    await expect(close, 'Shift+Tab on the first button goes to the last control').not.toBeFocused();
    await page.keyboard.press('Tab');
    await expect(close, 'Tab on the last control goes to the first button').toBeFocused();

    if (!open) return;
    await close.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('[data-test-opener]')).toBeFocused();
  });
}
