import { expect, test, type Locator, type Page } from '@playwright/test';
import { laptop, monitor, phone, tabletLandscape, tabletPortrait } from './screens';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Pages' });
const toggle = (page: Page) => page.getByRole('button', { name: /^(Collapse|Expand) the menu/ });
const iconLeft = (part: Locator) =>
  part
    .locator('svg')
    .first()
    .evaluate((icon) => Math.round(icon.getBoundingClientRect().left));
const expectOneColumn = async (page: Page) =>
  expect(await iconLeft(toggle(page))).toBe(await iconLeft(menu(page).getByRole('button', { name: 'Knowledge' })));
const names = (page: Page) => menu(page).getByText('Knowledge', { exact: true });

for (const screen of [monitor, laptop, tabletLandscape]) {
  test(`the menu collapses to icons and stays so after a reload at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/agents/orchestrators');
    await expect(names(page)).toBeVisible();
    await expectOneColumn(page);

    await toggle(page).click();
    await expect(names(page)).toBeHidden();
    await expectOneColumn(page);
    await expect(menu(page).getByRole('button', { name: 'Knowledge' })).toBeInViewport({ ratio: 1 });
    await page.reload();
    await expect(menu(page)).toBeVisible();
    await expect(names(page)).toBeHidden();

    await toggle(page).click();
    await expect(names(page)).toBeVisible();
  });
}

for (const screen of [tabletPortrait, phone]) {
  test(`there is no button for the menu at ${String(screen.width)}px`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/agents/orchestrators');
    await expect(page.locator('main:visible')).toBeVisible();
    await expect(toggle(page)).toBeHidden();
  });
}
