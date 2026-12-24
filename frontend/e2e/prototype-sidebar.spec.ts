import { expect, test } from '@playwright/test';

const PAGES = [
  'Knowledge',
  'Inbox',
  'Agents',
  'Stages',
  'Agents & Skills',
  'Boards',
  'Projects',
  'Statistics',
  'Blind test',
  'Issues',
  'Prevention',
  'Experiments',
];

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 768, height: 1024 },
]) {
  test(`the sidebar shows every page at once at ${String(width)}px and opens each one`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/prototype.html#/inbox');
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
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/prototype.html#/inbox');
  await expect(page.getByRole('heading', { name: 'Inbox', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toHaveCount(0);
  const map = page.getByRole('navigation', { name: 'Main' });
  for (const name of PAGES) {
    await page.getByRole('button', { name: 'Workspace map' }).click();
    await expect(map.getByRole('button', { name: 'Agents', exact: true })).toHaveText(/\d+$/);
    await map.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
    await expect(map).toHaveCount(0);
  }
});

for (const theme of ['Light', 'Dark']) {
  test(`the ${theme} theme chosen in Settings stays after a reload`, async ({ page }) => {
    await page.goto('/prototype.html#/settings');
    await page.getByRole('tab', { name: 'General' }).click();
    await page.getByRole('combobox', { name: 'Theme' }).click();
    await page.getByRole('option', { name: theme }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase());
  });
}
