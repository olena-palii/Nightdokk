import { expect, test, type Locator, type Page } from '@playwright/test';
import { laptop, phone } from './screens';
import { pick } from './select';

const TASK = 'Quick capture form in top bar';
const scroller = (page: Page) => page.locator('.workspace-scroll:visible');
const scrollTop = (page: Page) => scroller(page).evaluate((element) => element.scrollTop);

test('a board keeps its place when the window gets narrow and no task is open', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards/brd-1');
  await expect(page.getByRole('button', { name: TASK, exact: true })).toBeVisible();
  await scroller(page).evaluate((element) => element.scrollTo(0, 200));
  await page.setViewportSize({ width: 600, height: laptop.height });
  await page.evaluate(() => new Promise((painted) => requestAnimationFrame(() => requestAnimationFrame(painted))));
  expect(await scrollTop(page)).toBeGreaterThan(100);
});

test('closing a task on a phone returns to the same place on the board', async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto('/prototype.html#/boards/brd-1');
  const title = page.getByRole('button', { name: TASK, exact: true });
  await title.scrollIntoViewIfNeeded();
  const before = await scrollTop(page);
  expect(before).toBeGreaterThan(100);
  await title.click();
  await expect(page.getByRole('region', { name: `Details of ${TASK}` })).toBeVisible();
  expect(await scrollTop(page)).toBe(0);
  await page.getByRole('button', { name: 'Close task details' }).click();
  await expect(title).toBeVisible();
  expect(await scrollTop(page)).toBe(before);
});

const READY_TASK = 'Audit container mount exclusions';

test('opening a task beside the board does not move the top of the board', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards/brd-1');
  const top = [
    page.getByRole('tablist', { name: 'Boards' }),
    page.getByRole('textbox', { name: 'Filter board tasks' }),
    page.getByRole('meter', { name: /progress$/ }).first(),
  ];
  const places = () =>
    Promise.all(
      top.map((item) =>
        item.evaluate((element) => {
          const { x, width, height } = element.getBoundingClientRect();
          return { x, width, height };
        }),
      ),
    );
  const task = page.getByRole('button', { name: READY_TASK, exact: true });
  await expect(task).toBeVisible();
  const before = await places();
  await task.click();
  await expect(page.getByRole('region', { name: `Details of ${READY_TASK}` })).toBeVisible();
  expect(await places()).toEqual(before);
});

async function expectStatusStays(page: Page, facts: Locator) {
  const status = facts.getByRole('combobox', { name: `Status of ${READY_TASK}` });
  const places = async () => ({
    status: await facts.getByText('Ready', { exact: true }).boundingBox(),
    priority: await facts.getByRole('combobox', { name: `Priority of ${READY_TASK}` }).boundingBox(),
  });
  await expect(status).toBeVisible();
  const before = await places();
  const assignee = facts.getByRole('combobox', { name: `Assignee of ${READY_TASK}` });
  await expect(assignee).not.toContainText('Agent');
  await pick(assignee, 'agent');
  await expect(assignee).toContainText('Agent');
  await status.click();
  await expect(page.getByRole('option')).toHaveText(['Ready', "Won't do"]);
  await page.keyboard.press('Escape');
  expect(await places()).toEqual(before);
}

test('giving a task to an agent leaves its status and priority in place in the details', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/boards/brd-1');
  await page.getByRole('button', { name: READY_TASK, exact: true }).click();
  await expectStatusStays(page, page.getByRole('region', { name: `Details of ${READY_TASK}` }));
});

test('giving a task to an agent leaves its status and priority in place in Full view', async ({ page }) => {
  await page.setViewportSize(laptop);
  await page.goto('/prototype.html#/task/tsk-19');
  await expectStatusStays(page, page.getByRole('main'));
});
