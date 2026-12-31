import { expect, test, type Locator, type Page } from '@playwright/test';
import { collapseMenu } from './menu';
import { laptop, phone, screens, tabletPortrait, wideScreens } from './screens';
import { showLongSessionList } from './sessions-list';

const ROUTES = [
  '#/agents/orchestrators',
  '#/agents/done',
  '#/sessions/active',
  '#/agents/requests',
  '#/agents/ready',
  '#/issues/issues',
  '#/agents/orchestrators/run-110/overview',
];

async function open(page: Page, hash: string) {
  await page.goto(`/prototype.html${hash}`);
  await expect(page.locator('main:visible')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

function nextFrames(element: Locator) {
  return element.evaluate(() => new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn))));
}

function tableProblems(table: Locator) {
  return table.evaluate((element) => {
    const out: string[] = [];
    let scroller = element.parentElement;
    while (scroller && !['auto', 'scroll'].includes(getComputedStyle(scroller).overflowX)) scroller = scroller.parentElement;
    if (!scroller) return ['no scroller'];
    const hidden = scroller.scrollWidth - scroller.clientWidth;
    if (hidden > 0) out.push(`${String(hidden)}px of the table are hidden sideways`);
    const box = scroller.getBoundingClientRect();
    const cells = [...element.querySelectorAll('tbody tr:has(> td:nth-child(2))')]
      .slice(0, 1)
      .flatMap((row) => [...row.children])
      .filter((cell) => cell.getBoundingClientRect().width > 0);
    cells.forEach((cell, index) => {
      const rect = cell.getBoundingClientRect();
      if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5) out.push(`column ${String(index + 1)} is outside the box`);
    });
    const title = element.querySelector('td.issue-cell-title')?.getBoundingClientRect().width ?? 0;
    const shownAsTable = getComputedStyle(element).display === 'table';
    if (element.classList.contains('issue-grid') && shownAsTable && title < 180) out.push(`Issue column is ${String(title)}px`);
    return out;
  });
}

async function selectedTabProblems(page: Page) {
  const strip = page.getByRole('tablist', { name: /^(Agents|Sessions) view sections$/ });
  const box = await strip.boundingBox();
  const tab = await strip.getByRole('tab', { selected: true }).boundingBox();
  if (!box || !tab) return ['missing tab strip'];
  const inside = tab.x >= box.x - 0.5 && tab.x + tab.width <= box.x + box.width + 0.5;
  return inside && tab.y >= box.y - 0.5 && tab.y + tab.height <= box.y + box.height + 0.5 ? [] : ['selected tab is clipped'];
}

async function routeProblems(page: Page, hash: string, width: number) {
  await open(page, hash);
  const agents = hash.startsWith('#/agents') || hash.startsWith('#/sessions');
  const table = agents ? page.getByRole('tabpanel', { name: 'Run list' }).locator('table') : page.locator('table.issue-grid');
  if (hash.includes('/run-') && width < 700) return [];
  await expect(table).toBeVisible();
  return [...(await tableProblems(table)), ...(agents ? await selectedTabProblems(page) : [])];
}

for (const { width, height } of screens) {
  test(`run and issue tables show every column at ${String(width)}x${String(height)}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const problems: string[] = [];
    for (const hash of ROUTES) {
      problems.push(...(await routeProblems(page, hash, width)).map((problem) => `${hash}: ${problem}`));
    }
    expect(problems).toEqual([]);
  });
}

test('every issue takes one line of the same height on a laptop, with all its tags and task links', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/issues/issues');
  const table = page.locator('table.issue-grid');
  await expect(table).toBeVisible();
  await expect(table.locator('.issue-tags').getByRole('button')).toHaveCount(14);
  await expect(table.getByRole('button', { name: /^Edit [A-Z]+-/ })).toHaveCount(18);
  await expect(table.locator('td.issue-cell-task').getByRole('link')).toHaveCount(4);
  const heights = await table
    .locator('tbody tr:not(.run-day)')
    .evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().height)));
  expect(Math.max(...heights)).toBeLessThanOrEqual(44);
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
});

for (const { width, height } of [tabletPortrait, phone]) {
  test(`an issue card keeps each group of facts on one line at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '#/issues/issues');
    const table = page.locator('table.issue-grid');
    await expect(table).toHaveCSS('display', 'block');
    const spread = await table.evaluate((element) =>
      [...element.querySelectorAll('tbody tr:not(.run-day)')].flatMap((row, index) =>
        [
          ['state', 'key', 'severity', 'time'],
          ['tags', 'run', 'task', 'edit'],
        ].flatMap((names) => {
          const centers = names
            .map((name) => row.querySelector(`.issue-cell-${name}`)?.getBoundingClientRect())
            .filter((rect) => rect !== undefined && rect.height > 0)
            .map((rect) => (rect ? rect.top + rect.height / 2 : 0));
          return Math.max(...centers) - Math.min(...centers) > 8 ? [`row ${String(index + 1)}: ${names.join(', ')}`] : [];
        }),
      ),
    );
    expect(spread).toEqual([]);
  });
}

test('every issue shows the same facts at every width', async ({ page }) => {
  for (const { width, height } of screens) {
    await page.setViewportSize({ width, height });
    await open(page, '#/issues/issues');
    const row = page.getByRole('main').locator('tr', { hasText: 'OA-10' });
    for (const name of ['state', 'key', 'title', 'tags', 'severity', 'run', 'task', 'time', 'edit'])
      await expect(row.locator(`.issue-cell-${name}`), `${name} at ${String(width)}px`).toBeVisible();
  }
});

test('the run list keeps its first visible row when it turns into cards', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/sessions/active');
  await showLongSessionList(page, 'sessions/active');
  const panel = page.getByRole('tabpanel', { name: 'Run list' });
  const row = panel.locator('tbody tr').nth(8);
  await expect(row).toBeVisible();
  await row.evaluate((element) => {
    element.scrollIntoView({ block: 'start' });
  });
  await nextFrames(panel);
  const topRow = () =>
    panel.evaluate((element) => {
      const top = element.getBoundingClientRect().top + 45;
      return [...element.querySelectorAll('tbody tr')].findIndex((item) => item.getBoundingClientRect().bottom > top);
    });
  const before = await topRow();
  await page.setViewportSize(phone);
  await expect(panel.locator('table')).toHaveCSS('display', 'block');
  await nextFrames(panel);
  expect(await topRow()).toBe(before);
});

test('a dialog opened from an issue covers the viewport', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/issues/issues');
  await page
    .getByRole('button', { name: /^Edit [A-Z]+-/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const corner = await page.evaluate(() => document.elementFromPoint(5, 5)?.closest('[role="presentation"], [aria-modal="true"]') !== null);
  expect(corner).toBe(true);
});

for (const { width, height } of wideScreens) {
  test(`collapsing the menu keeps the runs and issues as easy to read at ${String(width)}px`, async ({ page, context }) => {
    const wide = await context.newPage();
    await collapseMenu(wide);
    const lines = async (view: Page, hash: string, parts: string) => {
      await view.setViewportSize({ width, height });
      await open(view, hash);
      return view.locator(parts).evaluateAll((all) =>
        all.map((part) => ({
          text: part.textContent,
          lines: Math.round(part.getBoundingClientRect().height / parseFloat(getComputedStyle(part).lineHeight)),
          cut: part.scrollHeight > part.clientHeight + 1,
        })),
      );
    };
    for (const [hash, parts] of [
      ['#/agents/requests', '.run-row-title'],
      ['#/issues/issues', '.issue-title'],
    ] as const) {
      const before = await lines(page, hash, parts);
      const after = await lines(wide, hash, parts);
      expect(before.length).toBeGreaterThan(5);
      expect(after.filter(({ cut }) => cut)).toEqual([]);
      expect(after.filter((part, index) => part.lines > (before[index]?.lines ?? 0))).toEqual([]);
    }
  });
}

test('Done of one project keeps how each run ended readable on a tablet', async ({ page }) => {
  await page.setViewportSize(tabletPortrait);
  await open(page, '#/agents/done');
  const ends = page.getByRole('tabpanel', { name: 'Run list' }).locator('td.run-row-cell-status > span');
  const narrowest = () => ends.evaluateAll((all) => Math.min(...all.map((end) => end.clientWidth)));
  const allProjects = await narrowest();
  await page.getByRole('combobox', { name: 'Project' }).click();
  await page.getByRole('option', { name: 'GrandCapital' }).click();
  await expect(page.locator('col.run-row-cell-project')).toHaveCount(0);
  expect(await narrowest()).toBeGreaterThanOrEqual(allProjects);
});

test('long tags and a second linked task stay inside their columns', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/issues/issues');
  await page.getByRole('button', { name: 'Edit ND-36' }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit ND-36' });
  await dialog.getByRole('textbox', { name: 'Task that fixes ND-36' }).fill('ND-10');
  await dialog.getByRole('button', { name: 'Link task' }).click();
  await dialog.getByLabel('Tags (comma-separated)').fill('agentic-workflows, sqlite-lock, audio');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row', { name: /ND-36/ });
  await expect(row.getByText('+1')).toHaveCount(2);
  const spilled = await row.evaluate((element) =>
    [...element.querySelectorAll('td')].flatMap((cell) => {
      const edge = cell.getBoundingClientRect().right;
      return [...cell.querySelectorAll('a, button, span')].some((part) => part.getBoundingClientRect().right > edge + 0.5)
        ? [cell.className]
        : [];
    }),
  );
  expect(spilled).toEqual([]);
});
