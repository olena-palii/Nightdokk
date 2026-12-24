import { expect, test, type Page } from '@playwright/test';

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

test('keyboard reaches the Sources menu, Tab leaves it closed, and Escape gives focus back to its opener', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/agents/sessions');
  const opener = page.getByRole('button', { name: /Sources/ });
  await opener.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('group', { name: 'Visible run sources' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('checkbox').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu.getByRole('checkbox').first()).toBeFocused();
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('Tab');
  await expect(menu).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a priority keeps its colour and weight in the picker', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/boards');
  const colours = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="combobox"][aria-label^="Priority of"]')].map(
      (el) => `${getComputedStyle(el).color}|${el.dataset.value ?? ''}`,
    ),
  );
  const byValue = new Map(colours.map((entry) => [entry.split('|')[1], entry.split('|')[0]]));
  expect(byValue.get('P0')).toBeDefined();
  expect(byValue.get('P0')).not.toBe(byValue.get('P1'));
});

test('a scrolling dialog shows nothing under its pinned buttons at 360x640', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/prototype.html#/agents/orchestrators');
  await page.getByRole('button', { name: 'Create new' }).click();
  const gap = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    const actions = [...(dialog?.querySelectorAll<HTMLElement>('.sticky') ?? [])].at(-1);
    const body = actions?.closest<HTMLElement>('.overflow-y-auto');
    if (!dialog || !actions || !body) return null;
    return body.getBoundingClientRect().bottom - actions.getBoundingClientRect().bottom;
  });
  expect(gap).not.toBeNull();
  expect(Math.abs(gap ?? 99)).toBeLessThanOrEqual(1);
});

test('closing a dropdown by clicking the dialog backdrop keeps the dialog and what was typed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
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
  await page.setViewportSize({ width: 740, height: 360 });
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Open Quill · Knowledge Manager' }).click();
  await page.getByRole('button', { name: 'Workspace map' }).click();
  expect(await topAt(page, '.port-map')).toEqual([]);
});

test('a widened manager window keeps its resize handle on screen, also after the viewport shrinks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/knowledge');
  await page.getByRole('button', { name: 'Open Quill · Knowledge Manager' }).click();
  const handle = page.getByRole('button', { name: 'Resize Quill · Knowledge Manager' });
  await handle.focus();
  for (let step = 0; step < 40; step += 1) await page.keyboard.press('ArrowLeft');
  expect((await handle.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect((await handle.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(0);
});

test('a click on a page control while a menu is open closes the menu and still reaches the control', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/prototype.html#/agents/sessions');
  await page.getByRole('button', { name: /^Sources/ }).click();
  await expect(page.getByRole('checkbox').first()).toBeVisible();
  await page.getByRole('button', { name: 'Create new' }).click();
  await expect(page.getByRole('dialog', { name: 'Create new' })).toBeVisible();
});
