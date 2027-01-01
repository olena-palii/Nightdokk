import { expect, test, type Page } from '@playwright/test';
import { laptop, phone, tabletLandscape } from './screens';

async function topAt(page: Page, selector: string) {
  return page.evaluate((css) => {
    const el = document.querySelector<HTMLElement>(css);
    if (!el) return ['missing'];
    const box = el.getBoundingClientRect();
    const out: string[] = [];
    for (let row = 0; row <= 4; row += 1) {
      for (let column = 0; column <= 4; column += 1) {
        const x = box.left + 18 + ((box.width - 36) * column) / 4;
        const y = Math.min(box.top + 18 + ((box.height - 36) * row) / 4, window.innerHeight - 2);
        const top = document.elementFromPoint(x, y);
        if (!top || !el.contains(top)) out.push(`${String(Math.round(x))},${String(Math.round(y))}`);
      }
    }
    return out;
  }, selector);
}

test('only P0 and P1 tasks show their priority in the danger colour on a board', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards/brd-1');
  const pickers = page.getByRole('combobox', { name: /^Priority of/ });
  await expect(pickers).toHaveCount(25);
  const marked = await pickers.evaluateAll((items) =>
    items
      .filter((item) => {
        const sample = item.parentElement?.appendChild(document.createElement('i'));
        if (!sample) return false;
        sample.style.color = 'var(--color-danger-text)';
        const danger = getComputedStyle(sample).color;
        sample.remove();
        return getComputedStyle(item).color === danger;
      })
      .map((item) => item.textContent),
  );
  const urgent = (await pickers.allTextContents()).filter((text) => text === 'P0' || text === 'P1');
  expect(new Set(urgent)).toEqual(new Set(['P0', 'P1']));
  expect(marked).toEqual(urgent);
});

test('closing a dropdown by clicking the dialog backdrop keeps the dialog and what was typed', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/agents/orchestrators');
  await page.getByRole('button', { name: 'Create new' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create new' });
  await dialog.getByRole('textbox', { name: 'Task' }).fill('Keep me');
  await dialog.getByRole('combobox').first().click();
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.mouse.click(10, 10);
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox', { name: 'Task' })).toHaveValue('Keep me');
});

test('a long dropdown reopens with the chosen option in view', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/blind-tests/new');
  const select = page.getByRole('combobox', { name: 'Agent for Version 1' });
  await select.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await select.click();
  const selected = page.getByRole('listbox').getByRole('option', { selected: true });
  await expect(selected).toBeInViewport();
});

test('the Workspace map is drawn above the open manager window', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Open Statement import · Manager' }).click();
  await page.getByRole('button', { name: 'Workspace map' }).click();
  expect(await topAt(page, '.port-map')).toEqual([]);
});

test('a widened manager window keeps its resize handle on screen, also after the viewport shrinks', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Open Statement import · Manager' }).click();
  const handle = page.getByRole('button', { name: 'Resize Statement import · Manager' });
  await handle.focus();
  for (let step = 0; step < 40; step += 1) await page.keyboard.press('ArrowLeft');
  expect((await page.getByRole('dialog', { name: 'Statement import · Manager' }).boundingBox())?.width).toBeGreaterThan(
    tabletLandscape.width,
  );
  expect((await handle.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
  await page.setViewportSize(tabletLandscape);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect((await handle.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
});

test('a click on a page control while a menu is open closes the menu and still reaches the control', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/sessions/active');
  await page.getByRole('button', { name: 'Show provider limits' }).click();
  const menu = page.locator('[data-popover]');
  await expect(menu).toBeVisible();
  await page.getByRole('button', { name: 'Create new' }).click();
  await expect(page.getByRole('dialog', { name: 'Create new' })).toBeVisible();
  await expect(menu).toHaveCount(0);
});
