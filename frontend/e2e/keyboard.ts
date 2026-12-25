import type { Locator, Page } from '@playwright/test';
import { phone, tabletLandscape, tabletPortrait } from './screens';

export const keyboardScreens = [
  { screen: phone, keyboard: 347 },
  { screen: tabletPortrait, keyboard: 370 },
  { screen: tabletLandscape, keyboard: 410 },
];

export const keyboardWays = ['covers the page', 'shrinks the window'] as const;
export type KeyboardWay = (typeof keyboardWays)[number];

const FRAME = '.night-workspace, .shift-mast, .workspace-tools, .page-head-slot, .workspace-scroll, [role="dialog"], [data-popover]';

async function settle(page: Page) {
  await page.evaluate(async () => {
    for (let frame = 0; frame < 4; frame += 1) await new Promise(requestAnimationFrame);
  });
}

export async function frameBoxes(page: Page) {
  await settle(page);
  return page.locator(FRAME).evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return `${(element.getAttribute('class') ?? '').slice(0, 30)}: ${[x, y, width, height].map(Math.round).join(' ')}`;
    }),
  );
}

export async function openKeyboard(page: Page, way: KeyboardWay, keyboard: number) {
  const size = page.viewportSize();
  if (!size) throw new Error('No screen size');
  if (way === 'shrinks the window') {
    await page.setViewportSize({ width: size.width, height: size.height - keyboard });
  } else {
    await page.evaluate((covered) => {
      const seen = window.visualViewport;
      if (!seen) throw new Error('No visual viewport');
      const height = window.innerHeight - covered;
      const field = document.activeElement?.getBoundingClientRect();
      const offset = Math.round(Math.min(covered, Math.max(0, (field?.bottom ?? 0) + 8 - height)));
      Object.defineProperty(seen, 'height', { configurable: true, get: () => height });
      Object.defineProperty(seen, 'offsetTop', { configurable: true, get: () => offset });
      seen.dispatchEvent(new Event('resize'));
      seen.dispatchEvent(new Event('scroll'));
    }, keyboard);
  }
  await settle(page);
}

export async function closeKeyboard(page: Page, way: KeyboardWay, keyboard: number) {
  const size = page.viewportSize();
  if (!size) throw new Error('No screen size');
  if (way === 'shrinks the window') {
    await page.setViewportSize({ width: size.width, height: size.height + keyboard });
  } else {
    await page.evaluate(() => {
      const seen = window.visualViewport;
      if (!seen) throw new Error('No visual viewport');
      Reflect.deleteProperty(seen, 'height');
      Reflect.deleteProperty(seen, 'offsetTop');
      seen.dispatchEvent(new Event('resize'));
      seen.dispatchEvent(new Event('scroll'));
    });
  }
  await settle(page);
}

export function typingProblems(field: Locator): Promise<string[]> {
  return field.evaluate((element) => {
    const problems: string[] = [];
    const seen = window.visualViewport;
    const top = seen?.offsetTop ?? 0;
    const bottom = top + (seen?.height ?? window.innerHeight);
    const covered = (part: Element) => {
      const box = part.getBoundingClientRect();
      if (box.top < top - 1 || box.top + Math.min(box.height, 28) > bottom + 1) return 'is off the screen';
      const over = document.elementFromPoint(box.left + box.width / 2, box.top + Math.min(box.height, 28) / 2);
      return over && (part.contains(over) || over.contains(part)) ? null : 'is covered';
    };
    const name = (part: Element) =>
      part.getAttribute('aria-label') ?? (part.textContent.trim() || part.getAttribute('placeholder') || part.id);
    const wrong = covered(element);
    if (wrong) problems.push(`the field "${name(element)}" ${wrong}`);
    const group = element.closest('form, [role="dialog"], [data-popover], .chat-input') ?? element.parentElement;
    for (const button of group?.querySelectorAll('button') ?? []) {
      if (!button.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const unreachable = covered(button);
      if (unreachable) problems.push(`the button "${name(button)}" ${unreachable}`);
    }
    element.scrollIntoView({ block: 'nearest' });
    return problems;
  });
}
