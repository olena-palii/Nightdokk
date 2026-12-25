import { expect, test } from '@playwright/test';
import { closeKeyboard, frameBoxes, keyboardScreens, openKeyboard } from './keyboard';

test.use({ hasTouch: true, isMobile: true });

for (const { screen, keyboard } of keyboardScreens) {
  const size = `${String(screen.width)}x${String(screen.height)}`;

  test(`the page makes room before a known keyboard opens at ${size}`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/agents/orchestrators');
    const search = page.getByPlaceholder(/^Search runs/);
    await expect(search).toBeVisible();
    const closed = await frameBoxes(page);
    await search.focus();
    await openKeyboard(page, 'covers the page', keyboard);
    await expect(page.locator('.workspace-tools')).toBeHidden();
    await closeKeyboard(page, 'covers the page', keyboard);
    await search.blur();
    expect(await frameBoxes(page)).toEqual(closed);

    await search.focus();
    const ready = await frameBoxes(page);
    await openKeyboard(page, 'covers the page', keyboard);
    expect(await frameBoxes(page)).toEqual(ready);
    expect(ready).not.toEqual(closed);
    await closeKeyboard(page, 'covers the page', keyboard);
    await search.blur();
    expect(await frameBoxes(page)).toEqual(closed);
  });

  test(`the footer stays under the keyboard while typing to the inbox at ${size}`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/agents/orchestrators');
    const inbox = page.locator('.mast-inbox input:not([type="file"])');
    test.skip(!(await inbox.isVisible()), 'The inbox field is in the menu here');
    await inbox.focus();
    await openKeyboard(page, 'covers the page', keyboard);
    await expect(page.locator('.workspace-tools')).toBeHidden();
    await closeKeyboard(page, 'covers the page', keyboard);
    await expect(page.locator('.workspace-tools')).toBeVisible();
  });
}
