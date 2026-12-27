import { expect, test, type Locator, type Page } from '@playwright/test';
import { laptop, monitor, phone, screens, tabletPortrait } from './screens';

async function open(page: Page, hash: string) {
  await page.goto(`/prototype.html${hash}`);
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const { width, height } of screens) {
  test(`the prevention table shows every column and whole tags at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '#/issues/tags');
    const table = page.getByRole('table');
    await expect(table).toBeVisible();
    const problems = await table.evaluate((element) => {
      const out: string[] = [];
      const scroller = element.parentElement;
      if (!scroller) return ['no scroller'];
      const hidden = scroller.scrollWidth - scroller.clientWidth;
      if (hidden > 0) out.push(`${String(hidden)}px of the table are hidden sideways`);
      const box = scroller.getBoundingClientRect();
      element.querySelectorAll('tbody td').forEach((cell) => {
        const rect = cell.getBoundingClientRect();
        if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5) out.push(`${cell.textContent} is outside the box`);
      });
      element.querySelectorAll('tbody tr > td:first-child > div > span:first-child').forEach((tag) => {
        const range = document.createRange();
        range.selectNodeContents(tag);
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        if (lines.size > 1) out.push(`${tag.textContent} is on ${String(lines.size)} lines`);
      });
      return out;
    });
    expect(problems).toEqual([]);
  });
}

test('agent and skill names stay on one line in statistics on a phone', async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page, '#/statistics/definitions');
  const table = page.getByRole('table', { name: 'Usage by definition' });
  await expect(table).toBeVisible();
  const broken = await table.evaluate((element) =>
    [...element.querySelectorAll('tbody th > :first-child')]
      .filter((name) => new Set([...name.getClientRects()].map((rect) => Math.round(rect.top))).size > 1)
      .map((name) => name.textContent),
  );
  expect(broken).toEqual([]);
});

test('an experiment card shows its description, up to three lines, on a laptop', async ({ page }) => {
  await page.setViewportSize(laptop);
  await open(page, '#/experiments');
  const descriptions = page.getByRole('article').getByText(/of measuring, read the numbers after day 3/);
  await expect(descriptions).toHaveCount(2);
  const clipped = await descriptions.evaluateAll((notes) =>
    notes
      .filter((note) => note.clientHeight < Math.min(note.scrollHeight, 3 * parseFloat(getComputedStyle(note).lineHeight)) - 1)
      .map((note) => `${String(note.clientHeight)} of ${String(note.scrollHeight)}px: ${note.textContent}`),
  );
  expect(clipped).toEqual([]);
});

for (const { width, height, full } of [
  { ...laptop, full: false },
  { ...monitor, full: true },
]) {
  test(`the last return reason takes up to three lines and uses its cell at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const problems: string[] = [];
    for (const hash of ['#/agents/requests', '#/agents/ready', '#/agents/orchestrators']) {
      await open(page, hash);
      await expect(page.locator('.last-return').first()).toBeVisible();
      const found = await page.locator('.last-return').evaluateAll(
        (reasons, wide) =>
          reasons.flatMap((reason) => {
            const out: string[] = [];
            const style = getComputedStyle(reason);
            const text = reason.textContent;
            if (reason.clientHeight > 3 * parseFloat(style.lineHeight) + 1) out.push(`${text} is on more than three lines`);
            const cell = reason.closest('td');
            if (!cell) return ['no cell'];
            const padding = parseFloat(getComputedStyle(cell).paddingLeft) + parseFloat(getComputedStyle(cell).paddingRight);
            const truncated = reason.scrollWidth > reason.clientWidth || reason.scrollHeight > reason.clientHeight + 1;
            if (truncated && cell.clientWidth - padding - reason.clientWidth > 1) out.push(`${text} is cut with room left in the cell`);
            if (truncated && wide && reason.clientWidth < 300) out.push(`${text} is cut at ${String(reason.clientWidth)}px`);
            return out;
          }),
        full,
      );
      problems.push(...found.map((problem) => `${hash}: ${problem}`));
    }
    expect(problems).toEqual([]);
  });
}

test('a card in All tasks shows its story name in up to two lines on a portrait tablet', async ({ page }) => {
  await page.setViewportSize(tabletPortrait);
  await open(page, '#/boards');
  await page.getByRole('button', { name: 'All tasks' }).click();
  const cards = page.getByRole('region', { name: /^All tasks / }).getByRole('group');
  const stories = cards.getByText(
    /^(Modular Feature Architecture|Visual Gallery & Theme Tokens|Full-Page Review & Screenshot Diff|Attention Center & Quick Capture|Knowledge & Tag Prevention|Container Security & SQLite Hygiene)$/,
  );
  await expect(stories).toHaveCount(18);
  const clipped = await stories.evaluateAll((items) =>
    items.flatMap((story) => {
      const twoLines = 2 * parseFloat(getComputedStyle(story).lineHeight);
      const sideways = story.scrollWidth > story.clientWidth;
      const cut = story.clientHeight < Math.min(story.scrollHeight, twoLines) - 1;
      return sideways || cut ? [story.textContent] : [];
    }),
  );
  expect(clipped).toEqual([]);
});

async function openManager(page: Page, hash: string, stored?: { width: number; height: number }) {
  await open(page, hash);
  if (stored)
    await page.evaluate((size) => {
      sessionStorage.setItem('nightdokk:manager-window', JSON.stringify(size));
    }, stored);
  await page.getByRole('button', { name: /^Open .*Manager/ }).click();
  const win = page.getByRole('dialog', { name: /Manager$/ });
  await expect(win).toBeVisible();
  return win;
}

function managerProblems(element: Element) {
  const [head, , frame] = element.querySelector(':scope > div:last-child')?.children ?? [];
  if (!head || !frame) return ['missing parts'];
  const out: string[] = [];
  const [title, subtitle] = head.querySelector(':scope > div:first-child > div')?.children ?? [];
  if (!title || title.scrollWidth > title.clientWidth) out.push('the title is cut');
  const text = subtitle?.querySelector('span');
  if (!subtitle || !text) return [...out, 'no subtitle'];
  const shown = text.getBoundingClientRect().top < subtitle.getBoundingClientRect().bottom - 1;
  if (shown && text.getBoundingClientRect().right > subtitle.getBoundingClientRect().right + 0.5) out.push('the subtitle is cut');
  const messages = frame.getBoundingClientRect().height;
  if (messages < 120) out.push(`messages get ${String(messages)}px`);
  return out;
}

for (const hash of ['#/agents/orchestrators', '#/knowledge', '#/boards', '#/inbox', '#/experiments']) {
  for (const { name, width, height, stored } of [
    { name: 'its smallest size', ...laptop, stored: { width: 1, height: 1 } },
    { name: 'a phone', ...phone, stored: undefined },
  ]) {
    test(`the manager on ${hash} keeps its title and messages readable at ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const win = await openManager(page, hash, stored);
      expect(await win.evaluate(managerProblems)).toEqual([]);
    });
  }
}

test('dragging the manager header selects no text', async ({ page }) => {
  await page.setViewportSize(laptop);
  const win = await openManager(page, '#/agents/orchestrators');
  const box = await win.boundingBox();
  if (!box) throw new Error('Missing window');
  await page.mouse.move(box.x + box.width / 2, box.y + 30);
  await page.mouse.down();
  await page.mouse.move(box.x - 500, box.y - 150, { steps: 10 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
});

function hitProblems(control: Element) {
  control.scrollIntoView({ block: 'center', inline: 'center' });
  const box = control.getBoundingClientRect();
  const name = control.getAttribute('aria-label') ?? control.textContent;
  const reach = [-19, 0, 19];
  return reach.flatMap((dx) =>
    reach.flatMap((dy) => {
      const found = document.elementFromPoint(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy);
      return control.contains(found) ? [] : [`${name} is missed at ${String(dx)},${String(dy)}`];
    }),
  );
}

function overlapProblems() {
  const boxes = [...document.querySelectorAll<HTMLElement>('button, [role="tab"], [role="switch"], [role="combobox"]')]
    .filter((control) => {
      const box = control.getBoundingClientRect();
      return control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })
    .map((control) => {
      const box = control.getBoundingClientRect();
      const clipped = (rect: { left: number; right: number; top: number; bottom: number }) => {
        const seen = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        for (let node = control.parentElement; node; node = node.parentElement) {
          if (getComputedStyle(node).overflowX === 'visible') continue;
          const clip = node.getBoundingClientRect();
          seen.left = Math.max(seen.left, clip.left);
          seen.right = Math.min(seen.right, clip.right);
          seen.top = Math.max(seen.top, clip.top);
          seen.bottom = Math.min(seen.bottom, clip.bottom);
        }
        return seen;
      };
      const areas = ['::before', '::after'].map((part) => getComputedStyle(control, part)).filter((style) => style.content === '""');
      const width = Math.max(box.width, ...areas.map((style) => parseFloat(style.width) || 0));
      const height = Math.max(box.height, ...areas.map((style) => parseFloat(style.height) || 0));
      return {
        name: control.getAttribute('aria-label') ?? control.textContent,
        layer: control.closest('[role="dialog"]'),
        enlarged: areas.length > 0,
        box: clipped(box),
        area: clipped({
          left: box.x + (box.width - width) / 2,
          right: box.x + (box.width + width) / 2,
          top: box.y + (box.height - height) / 2,
          bottom: box.y + (box.height + height) / 2,
        }),
      };
    });
  if (boxes.length === 0) return ['no controls to compare'];
  return boxes.flatMap((one, index) =>
    boxes
      .slice(index + 1)
      .filter((other) => {
        const [first, second] = [one.enlarged ? one.area : one.box, other.enlarged ? other.area : other.box];
        return (
          one.layer === other.layer &&
          Math.min(first.right, second.right) - Math.max(first.left, second.left) > 0.5 &&
          Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > 0.5
        );
      })
      .map((other) => `${one.name} overlaps ${other.name}`),
  );
}

const TOUCH: { name: string; hash: string; prepare?: (page: Page) => Promise<unknown>; controls: (page: Page) => Locator[] }[] = [
  { name: 'inbox', hash: '#/inbox', controls: (page) => [page.getByRole('button', { name: /^Turn "/ })] },
  {
    name: 'prevention chips',
    hash: '#/issues/tags',
    controls: (page) => [page.getByRole('button', { name: /issue tags|^Uncovered/ })],
  },
  { name: 'run tabs', hash: '#/agents/orchestrators', controls: (page) => [page.getByRole('tab')] },
  {
    name: 'new run dialog',
    hash: '#/agents/orchestrators',
    prepare: (page) => page.getByRole('button', { name: 'Create new' }).click(),
    controls: (page) => {
      const dialog = page.getByRole('dialog');
      return [
        dialog.getByRole('button', { name: 'Close dialog' }),
        dialog.getByRole('button', { name: /^(Increase|Decrease) / }),
        dialog.getByRole('combobox'),
      ];
    },
  },
  {
    name: 'stage switches',
    hash: '#/library',
    controls: (page) => [page.getByRole('switch')],
  },
  {
    name: 'manager',
    hash: '#/agents/orchestrators',
    prepare: (page) => page.getByRole('button', { name: /^Open .*Manager/ }).click(),
    controls: (page) => {
      const win = page.getByRole('dialog', { name: /Manager$/ });
      return [
        win.getByRole('button', { name: /^Close / }),
        win.getByRole('button', { name: /dictation/i }),
        win.getByRole('button', { name: /^(What needs me\?|Stuck agents|Costs)$/ }),
      ];
    },
  },
];

test.describe('on a touch screen', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  for (const { name, hash, prepare, controls } of TOUCH) {
    test(`controls of the ${name} have a 40px hit area of their own`, async ({ page }) => {
      await open(page, hash);
      await prepare?.(page);
      const problems: string[] = [];
      for (const locator of controls(page)) {
        await expect(locator.first()).toBeVisible();
        for (const control of await locator.all()) problems.push(...(await control.evaluate(hitProblems)));
      }
      problems.push(...(await page.evaluate(overlapProblems)));
      expect(problems).toEqual([]);
    });
  }

  for (const hash of [
    '#/knowledge',
    '#/inbox',
    '#/agents/requests',
    '#/agents/ready',
    '#/agents/sessions',
    '#/agents/done',
    '#/agents/orchestrators/run-110/overview',
    '#/boards',
    '#/statistics/overview',
    '#/statistics/profiles',
    '#/statistics/definitions',
    '#/experiments',
    '#/issues/issues',
    '#/issues/tags',
    '#/library',
  ]) {
    test(`neighbouring hit areas on ${hash} do not overlap`, async ({ page }) => {
      await open(page, hash);
      expect(await page.evaluate(overlapProblems)).toEqual([]);
    });
  }
});

for (const { width, height } of [phone, tabletPortrait]) {
  test(`a run card shows the whole reason of its last return at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, '#/agents/ready');
    await expect(page.locator('.last-return').first()).toBeVisible();
    const cut = await page
      .locator('.last-return')
      .evaluateAll((reasons) =>
        reasons
          .filter((reason) => reason.scrollHeight > reason.clientHeight + 1 || reason.scrollWidth > reason.clientWidth + 1)
          .map((reason) => reason.textContent),
      );
    expect(cut).toEqual([]);
  });
}
