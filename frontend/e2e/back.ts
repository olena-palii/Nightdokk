import { expect, type Locator, type Page } from '@playwright/test';
import { parseRoute, type PrototypeRoute } from '../src/domain/route';
import { changeNextControl, scrollEverything, viewState } from './view-state';

export interface Transition {
  from: string;
  leave: (page: Page) => Locator;
  to: PrototypeRoute['page'];
  back: string | RegExp;
  open?: (page: Page) => Promise<unknown>;
}

const lowScreen = { width: 1436, height: 600 };

interface App {
  start: string;
}

const backButton = (page: Page, { back }: Transition) =>
  page.getByRole('button', typeof back === 'string' ? { name: `← Back to ${back}`, exact: true } : { name: back });

const address = (page: Page) => page.evaluate(() => window.location.hash);

export function settle(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const places = () => [...document.querySelectorAll('.workspace-page *')].map((element) => element.scrollTop).join();
    const loading = () =>
      document.querySelector('pre[data-highlighted="false"]') !== null || document.body.textContent.includes('Drawing the diagram');
    let last = places();
    for (let still = 0; still < 4; still += 1) {
      await new Promise(requestAnimationFrame);
      if (places() !== last || loading()) still = 0;
      last = places();
    }
  });
}

async function openStart(page: Page, { start }: App, { from, leave, open }: Transition) {
  await page.setViewportSize(lowScreen);
  await page.clock.setFixedTime(new Date('2026-07-20T10:00:00Z'));
  await page.goto(`${start}#/${from}`);
  await open?.(page);
  await expect(leave(page).first()).toBeVisible();
}

async function leaveBy(page: Page, { leave }: Transition, target: string | null) {
  const link = leave(page).first();
  if (target !== null && !(await link.isVisible())) {
    await page.evaluate((hash) => {
      window.location.hash = hash;
    }, target);
  } else await link.evaluate((element: HTMLElement) => element.click());
}

async function leaveAndReturn(page: Page, transition: Transition, target: string | null, goBack: () => Promise<unknown>) {
  await settle(page);
  const before = await viewState(page);
  await leaveBy(page, transition, target);
  await expect(page).not.toHaveURL((url) => url.hash === before.address);
  await expect(backButton(page, transition)).toBeVisible();
  const left = await address(page);
  expect(parseRoute(left).page).toBe(transition.to);
  await settle(page);
  await goBack();
  await expect(page).toHaveURL((url) => url.hash === before.address);
  await settle(page);
  return { before, after: await viewState(page), left };
}

export async function checkBackButton(page: Page, app: App, transition: Transition) {
  await openStart(page, app, transition);
  const press = () => backButton(page, transition).click();
  await settle(page);
  await scrollEverything(page);
  const first = await leaveAndReturn(page, transition, null, press);
  expect.soft(first.after, 'the page as it was opened, scrolled').toEqual(first.before);
  await scrollEverything(page, 0);
  const top = await leaveAndReturn(page, transition, first.left, press);
  expect.soft(top.after, 'the page as it was opened, at its top').toEqual(top.before);

  const done: string[] = [];
  for (let control = await changeNextControl(page, done); control; control = await changeNextControl(page, done)) {
    await scrollEverything(page);
    const { before, after } = await leaveAndReturn(page, transition, first.left, press);
    expect.soft(after, `after changing "${control.name}"`).toEqual(before);
  }
  expect(first.before.scrolled.length + done.length, 'something on the page can change').toBeGreaterThan(0);
}

export async function checkBrowserBack(page: Page, app: App, transition: Transition) {
  await openStart(page, app, transition);
  const press = () => page.goBack();
  const first = await leaveAndReturn(page, transition, null, press);
  expect.soft(first.after, 'the page as it was opened').toEqual(first.before);
  await changeNextControl(page, []);
  await scrollEverything(page);
  const { before, after } = await leaveAndReturn(page, transition, first.left, press);
  expect(after).toEqual(before);
}
