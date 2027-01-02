import type { Page } from '@playwright/test';

export interface Control {
  kind: string;
  name: string;
}

const CONTROLS = [
  'input:not([type="file"])',
  'textarea',
  'select',
  'summary',
  '[role="tab"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="combobox"]',
  '[role="row"][aria-selected]',
  'tr[aria-selected]',
  'button[aria-pressed]',
  'button[aria-expanded]:not([aria-haspopup])',
].join(',');

const MARK = 'data-next-control';

export function viewState(page: Page) {
  return page.evaluate((controls) => {
    const shown = (element: Element) => element.checkVisibility();
    const page = [...document.querySelectorAll('.workspace-page, [role="dialog"], [data-popover]')].filter(shown);
    const inside = (selector: string) => page.flatMap((part) => [...part.querySelectorAll(selector)]).filter(shown);
    const label = (element: Element) => (element.getAttribute('aria-label') ?? element.textContent).trim().slice(0, 60);
    const STATES = ['aria-selected', 'aria-checked', 'aria-pressed', 'aria-expanded', 'data-value'];
    return {
      address: window.location.hash,
      text: page.map((part) => (part as HTMLElement).innerText),
      controls: inside(controls).map((element) => {
        const states = STATES.map((name) => element.getAttribute(name));
        if (element instanceof HTMLInputElement) states.push(element.value, String(element.checked));
        if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) states.push(element.value);
        if (element.parentElement instanceof HTMLDetailsElement) states.push(String(element.parentElement.open));
        return `${label(element)}: ${states.filter((state) => state !== null).join(' ')}`;
      }),
      scrolled: inside('*')
        .filter((element) => element.scrollTop !== 0 || element.scrollLeft !== 0)
        .map((element) => `${element.className}: ${String(element.scrollLeft)}, ${String(element.scrollTop)}`),
    };
  }, CONTROLS);
}

export function scrollEverything(page: Page, share = 0.5) {
  return page.evaluate(
    ({ shortestRange, share }) => {
      const parts = [...document.querySelectorAll('.workspace-page')].filter((part) => part.checkVisibility());
      for (const element of parts.flatMap((part) => [...part.querySelectorAll('*')])) {
        const { overflowY } = getComputedStyle(element);
        if (!['auto', 'scroll'].includes(overflowY) || element.matches('textarea')) continue;
        const range = element.scrollHeight - element.clientHeight;
        if (range > shortestRange) element.scrollTop = Math.floor(range * share);
      }
    },
    { shortestRange: 50, share },
  );
}

const STOPS_WHEN_YOU_LEAVE = '[aria-label="Start dictation"]';

async function nextControl(page: Page, done: readonly string[]): Promise<Control | null> {
  return page.evaluate(
    ({ controls, done, mark, leftOut }) => {
      for (const marked of document.querySelectorAll(`[${mark}]`)) marked.removeAttribute(mark);
      const kindOf = (element: Element) => {
        const path = [];
        for (let part: Element | null = element; part && !part.matches('.workspace-page'); part = part.parentElement) {
          path.unshift(`${part.tagName.toLowerCase()}${part.getAttribute('role') ?? ''}`);
        }
        const own = element.matches('input, textarea, select, [role="combobox"], [role="switch"]')
          ? element.getAttribute('aria-label')
          : '';
        const group = element.parentElement?.closest('[aria-label]')?.getAttribute('aria-label');
        return `${path.join('>')} ${own ?? ''} in ${group ?? ''}`;
      };
      const parts = [...document.querySelectorAll('.workspace-page')].filter((part) => part.checkVisibility());
      const free = parts
        .flatMap((part) => [...part.querySelectorAll(controls)])
        .filter((element) => element.checkVisibility() && !element.matches(':disabled, [aria-disabled="true"], [readonly]'))
        .filter((element) => element.getAttribute('aria-selected') !== 'true' && !element.matches(leftOut))
        .map((element) => ({ element, kind: kindOf(element) }))
        .filter(({ kind }) => !done.includes(kind));
      const first = free[0];
      if (!first) return null;
      const last = free.filter(({ kind }) => kind === first.kind).at(-1) ?? first;
      last.element.setAttribute(mark, '');
      const name = last.element.getAttribute('aria-label') ?? last.element.textContent;
      return { kind: last.kind, name: name.trim().slice(0, 60) };
    },
    { controls: CONTROLS, done, mark: MARK, leftOut: STOPS_WHEN_YOU_LEAVE },
  );
}

export async function changeNextControl(page: Page, done: string[]): Promise<Control | null> {
  const control = await nextControl(page, done);
  if (!control) return null;
  done.push(control.kind);
  const target = page.locator(`[${MARK}]`);
  const { tag, type, role, numeric } = await target.evaluate((element) => ({
    tag: element.tagName,
    type: element.getAttribute('type'),
    role: element.getAttribute('role'),
    numeric: element.matches('[type="number"], [inputmode="numeric"], [inputmode="decimal"]'),
  }));
  await target.scrollIntoViewIfNeeded();
  if (tag === 'SELECT') await target.selectOption({ index: 1 });
  else if (role === 'combobox') {
    await target.evaluate((element: HTMLElement) => element.click());
    await page.getByRole('option').last().click();
    const company = page.getByRole('button', { name: 'Change company' });
    if (await company.isVisible()) await company.click();
  } else if (tag === 'TEXTAREA' || (tag === 'INPUT' && !['checkbox', 'radio'].includes(type ?? ''))) {
    await target.fill(numeric ? '2' : 'a');
    await target.blur();
  } else await target.evaluate((element: HTMLElement) => element.click());
  return control;
}
