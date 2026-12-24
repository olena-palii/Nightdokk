import { expect, test, type Locator, type Page } from '@playwright/test';
import { phone } from './screens';

async function open(page: Page, hash: string) {
  await page.goto(`/prototype.html${hash}`);
  await expect(page.locator('main')).toBeVisible();
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

for (const width of [360, 390, 540, 700, 768, 820, 900, 1024, 1280]) {
  test(`the prevention table shows every column and whole tags at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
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

for (const width of [360, 390, 520]) {
  test(`agent and skill names stay on one line in statistics at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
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
}

test('an experiment card shows its description, up to three lines, at 1280x720', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await open(page, '#/experiments');
  await expect(page.getByRole('article').first()).toBeVisible();
  const clipped = await page
    .getByRole('article')
    .locator('h3 + p')
    .evaluateAll((notes) =>
      notes
        .filter((note) => note.clientHeight < Math.min(note.scrollHeight, 3 * parseFloat(getComputedStyle(note).lineHeight)) - 1)
        .map((note) => `${String(note.clientHeight)} of ${String(note.scrollHeight)}px: ${note.textContent}`),
    );
  expect(clipped).toEqual([]);
});

for (const { width, full } of [
  { width: 1280, full: false },
  { width: 1920, full: true },
]) {
  test(`the last return reason stays on one line and uses its cell at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1080 });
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
            if (reason.clientHeight > parseFloat(style.lineHeight) + 1) out.push(`${text} is on more than one line`);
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

for (const width of [768, 820]) {
  test(`a card in All tasks shows its story name in up to two lines at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, '#/boards');
    await page.getByRole('button', { name: 'All tasks' }).click();
    const cards = page.getByRole('region', { name: /^All tasks / }).getByRole('group');
    await expect(cards.first()).toBeVisible();
    const clipped = await cards.evaluateAll((items) =>
      items.flatMap((card) => {
        const story = card.querySelector<HTMLElement>(':scope > div:first-child > span.text-style-caption');
        if (!story) return [];
        const twoLines = 2 * parseFloat(getComputedStyle(story).lineHeight);
        const sideways = story.scrollWidth > story.clientWidth;
        const cut = story.clientHeight < Math.min(story.scrollHeight, twoLines) - 1;
        return sideways || cut ? [story.textContent] : [];
      }),
    );
    expect(clipped).toEqual([]);
  });
}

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
    { name: 'its smallest size', width: 1280, height: 800, stored: { width: 1, height: 1 } },
    { name: 'a short screen', width: 844, height: 390, stored: undefined },
    { name: 'a phone', width: 360, height: 640, stored: undefined },
  ]) {
    test(`the manager on ${hash} keeps its title and messages readable at ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const win = await openManager(page, hash, stored);
      expect(await win.evaluate(managerProblems)).toEqual([]);
    });
  }
}

test('on a short screen the manager opens narrow and leaves Create new reachable', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const win = await openManager(page, '#/agents/orchestrators');
  expect((await win.boundingBox())?.width).toBe(320);
  const reachable = await page.getByRole('button', { name: 'Create new' }).evaluate((button) => {
    const box = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  });
  expect(reachable).toBe(true);
});

test('dragging the manager header selects no text', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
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
    .filter((control) => getComputedStyle(control, '::after').content === '""')
    .filter((control) => {
      const box = control.getBoundingClientRect();
      return control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })
    .map((control) => {
      const box = control.getBoundingClientRect();
      const width = Math.max(box.width, 40);
      const height = Math.max(box.height, 40);
      return {
        name: control.getAttribute('aria-label') ?? control.textContent,
        layer: control.closest('[role="dialog"]'),
        left: box.x + (box.width - width) / 2,
        right: box.x + (box.width + width) / 2,
        top: box.y + (box.height - height) / 2,
        bottom: box.y + (box.height + height) / 2,
      };
    });
  return boxes.flatMap((one, index) =>
    boxes
      .slice(index + 1)
      .filter(
        (other) =>
          one.layer === other.layer &&
          Math.min(one.right, other.right) - Math.max(one.left, other.left) > 0.5 &&
          Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > 0.5,
      )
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
    '#/statistics/efficiency',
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

for (const width of [360, 390, 768]) {
  test(`a run card shows the whole reason of its last return at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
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
