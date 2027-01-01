import { expect, test } from '@playwright/test';
import { laptop, monitor, phone, tabletPortrait } from './screens';
import { pick } from './select';

const PAGES = [
  'Home',
  'Designs',
  'Notes',
  'Agents',
  'Sessions',
  'Managers',
  'Boards',
  'Projects',
  'Project docs',
  'Project history',
  'Statistics',
  'Blind test',
  'Issues',
  'Prevention',
  'Experiments',
  'Agents & Skills',
];
const ONLY_ON_MAP = ['Agent setup', 'Manager setup', 'Settings'];

for (const { width, height } of [monitor, laptop, tabletPortrait]) {
  test(`the sidebar shows every page at once at ${String(width)}px and opens each one`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/projects');
    const sidebar = page.getByRole('navigation', { name: 'Pages' });
    await expect(sidebar.getByRole('button')).toHaveCount(PAGES.length);
    for (const name of PAGES) {
      const button = sidebar.getByRole('button', { name, exact: true });
      await expect(button).toBeInViewport({ ratio: 1 });
      await button.click();
      await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
      await expect(button).toHaveAttribute('aria-current', 'page');
    }
  });
}

test('on a phone the Map alone opens every page and shows the counts', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/projects');
  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
  const map = page.getByRole('navigation', { name: 'Main' });
  for (const name of [...PAGES, ...ONLY_ON_MAP]) {
    await page.getByRole('button', { name: 'Workspace map' }).click();
    await expect(map.getByRole('button', { name: 'Agents', exact: true })).toHaveText(/\d+$/);
    await map.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(map).toHaveCount(0);
  }
});

for (const screen of [laptop, phone]) {
  test(`a theme chosen in the Map at ${String(screen.width)}px keeps the Map open and stays after a reload`, async ({ page }) => {
    await page.setViewportSize(screen);
    await page.goto('/prototype.html#/projects');
    await page.getByRole('button', { name: 'Workspace map' }).click();
    const map = page.getByRole('navigation', { name: 'Main' });
    await pick(map.getByRole('combobox', { name: 'Theme' }), 'signal');
    await expect(page.locator('html')).toHaveAttribute('data-design', 'signal');
    await expect(map).toBeVisible();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-design', 'signal');
  });
}

for (const theme of ['Light', 'Dark']) {
  test(`the ${theme} theme chosen in Settings stays after a reload`, async ({ page }) => {
    await page.goto('/prototype.html#/settings');
    await page.getByRole('tab', { name: 'General' }).click();
    await page.getByRole('combobox', { name: 'Light or dark' }).click();
    await page.getByRole('option', { name: theme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
  });
}
