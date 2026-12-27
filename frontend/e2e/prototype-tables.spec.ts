import { expect, test, type Locator, type Page } from '@playwright/test';
import { collapseMenu } from './menu';
import { laptop, monitor, phone, screens, tabletLandscape, tabletPortrait, wideScreens } from './screens';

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
  await expect(page.locator('main')).toBeVisible();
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
    const cells = element.querySelectorAll('tbody tr:first-child td');
    cells.forEach((cell, index) => {
      const rect = cell.getBoundingClientRect();
      if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5) out.push(`column ${String(index + 1)} is outside the box`);
    });
    const title = cells[1]?.getBoundingClientRect().width ?? 0;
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
  if (hash.includes('/run-') && width < 1024) return [];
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

test('no run has its change count or worktree state alone on a line on a laptop', async ({ page }) => {
  await page.setViewportSize(laptop);
  const problems: string[] = [];
  for (const { hash, runs } of [
    { hash: '#/agents/requests', runs: 10 },
    { hash: '#/agents/ready', runs: 2 },
    { hash: '#/agents/orchestrators', runs: 5 },
    { hash: '#/agents/done', runs: 31 },
  ]) {
    await open(page, hash);
    const table = page.getByRole('tabpanel', { name: 'Run list' }).locator('table');
    await expect(table).toBeVisible();
    await expect(table.locator('.run-meta'), hash).toHaveCount(runs);
    problems.push(
      ...(await table.evaluate((element) =>
        [...element.querySelectorAll('.run-meta')].flatMap((meta) => {
          const items = [...meta.querySelectorAll<HTMLElement>(':scope > *, :scope > .run-meta-tail > *')]
            .filter((item) => !item.classList.contains('run-meta-tail'))
            .map((item) => ({ text: item.textContent, rect: item.getBoundingClientRect() }));
          const lines = new Map<number, string[]>();
          for (const { text, rect } of items) {
            const line = Math.round((rect.top + rect.bottom) / 20);
            lines.set(line, [...(lines.get(line) ?? []), text]);
          }
          return [...lines.values()]
            .slice(1)
            .filter((line) => line.length === 1 && /^(Clean|Dirty|\+\d)/.test(line[0] ?? ''))
            .map((line) => line.join());
        }),
      )),
    );
  }
  expect(problems).toEqual([]);
});

test('an issue keeps its tags on one line and its task link beside its key on a laptop', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/issues/issues');
  const table = page.getByRole('table');
  await expect(table).toBeVisible();
  const headers = await table.getByRole('columnheader').allTextContents();
  const column = (name: string) => table.getByRole('row').locator(`td:nth-child(${String(headers.indexOf(name) + 1)})`);
  const tags = column('Tags').getByRole('button');
  const links = column('Fixed by').getByRole('button', { name: /^Tasks that fix/ });
  await expect(tags).toHaveCount(14);
  await expect(links).toHaveCount(18);
  await expect(column('Fixed by').getByText(/^[A-Z]+-\d+$/)).toHaveCount(4);
  const wrapped: string[] = [];
  for (const cell of [...(await column('Tags').all()), ...(await column('Fixed by').all())]) {
    wrapped.push(
      ...(await cell.evaluate((element) => {
        const items = [...element.querySelectorAll('*')].filter((item) => item.childElementCount === 0 && item.textContent);
        const tops = items.map((item) => item.getBoundingClientRect()).map((rect) => rect.top + rect.height / 2);
        return Math.max(...tops) - Math.min(...tops) > 8 ? [element.textContent] : [];
      })),
    );
  }
  expect(wrapped).toEqual([]);
});

for (const { width, height } of [tabletLandscape, tabletPortrait]) {
  test(`an issue card uses the width of a ${String(width)}px tablet`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '#/issues/issues');
    const table = page.locator('table.issue-grid');
    await expect(table).toBeVisible();
    const spread = await table.evaluate((element) =>
      [...element.querySelectorAll('tbody tr')].flatMap((row, index) => {
        const centers = [...row.querySelectorAll('td:nth-child(n + 4)')]
          .map((cell) => cell.getBoundingClientRect())
          .map((rect) => rect.top + rect.height / 2);
        const apart = Math.max(...centers) - Math.min(...centers) > 8;
        const tall = row.getBoundingClientRect().height > 120;
        return apart || tall ? [`row ${String(index + 1)}: ${String(row.getBoundingClientRect().height)}px`] : [];
      }),
    );
    expect(spread).toEqual([]);
  });
}

test('the run list keeps its first visible row when it turns into cards', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/sessions/active');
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
    .getByRole('button', { name: /^Tasks that fix/ })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const corner = await page.evaluate(() => document.elementFromPoint(5, 5)?.closest('[role="presentation"], [aria-modal="true"]') !== null);
  expect(corner).toBe(true);
});

for (const { width, height } of [laptop, monitor]) {
  test(`the four stage columns are equally wide and sit under their names at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '#/agents/requests');
    const [names, bars] = await page.locator('.run-matrix').evaluate((table) =>
      ['thead .rail-names > [aria-hidden]', 'tbody tr:first-child .rail-marks > span'].map((selector) =>
        [...table.querySelectorAll(selector)].map((part) => {
          const box = part.getBoundingClientRect();
          return { left: Math.round(box.left), width: Math.round(box.width) };
        }),
      ),
    );
    expect(bars).toHaveLength(4);
    expect(new Set(bars?.map((bar) => bar.width)).size).toBe(1);
    expect(names).toEqual(bars);
  });
}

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
      ['#/agents/requests', '.run-identity .text-style-subheading, .stage-line p, .last-return'],
      ['#/issues/issues', '.issue-grid td:nth-child(2) button'],
    ] as const) {
      const before = await lines(page, hash, parts);
      const after = await lines(wide, hash, parts);
      expect(before.length).toBeGreaterThan(5);
      expect(after.filter(({ cut }) => cut)).toEqual([]);
      expect(after.filter((part, index) => part.lines > (before[index]?.lines ?? 0))).toEqual([]);
    }
  });
}
