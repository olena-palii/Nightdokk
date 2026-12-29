import { expect, type Page } from '@playwright/test';

const SCROLLS_SIDEWAYS = '[role="tablist"], [data-table-scroll], [data-steps-scroll], [role="img"], pre, .snap-x';

function findProblems(scrollsSideways: string): string[] {
  const popup = [...document.querySelectorAll<HTMLElement>('[data-popover], [role="dialog"], .port-map')]
    .filter((element) => element.checkVisibility({ visibilityProperty: true }))
    .at(-1);
  const root = popup ?? document.body;
  const problems = new Set<string>();
  const ICON = 32;
  const label = (element: Element) => (element.getAttribute('aria-label') ?? element.textContent).trim().replace(/\s+/g, ' ').slice(0, 40);
  const clips = (value: string) => value !== 'visible';
  const scrolls = (value: string) => value === 'auto' || value === 'scroll';

  const seen = window.visualViewport;
  const screenTop = seen?.offsetTop ?? 0;
  const screenBottom = screenTop + (seen?.height ?? window.innerHeight);

  if (document.documentElement.scrollWidth > window.innerWidth) problems.add('the page scrolls sideways');
  if (popup) {
    const box = popup.getBoundingClientRect();
    if (box.left < -1 || box.top < screenTop - 1 || box.right > window.innerWidth + 1 || box.bottom > screenBottom + 1)
      problems.add(`"${label(popup)}" leaves the screen`);
  }

  const shown = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    element.getBoundingClientRect().width > 1 &&
    element.getBoundingClientRect().height > 1;

  const textLines = (element: Element) => {
    const range = document.createRange();
    const size = parseFloat(getComputedStyle(element).fontSize);
    return [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim())
      .flatMap((node) => {
        range.selectNodeContents(node);
        return [...range.getClientRects()].map(
          (line) => new DOMRect(line.x, line.y + (line.height - size) / 2, line.width, Math.min(size, line.height)),
        );
      });
  };

  const shortened = (element: Element) => {
    for (let box: Element | null = element; box && box !== root.parentElement; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none') return true;
    }
    return false;
  };

  const clamped = (element: Element) => {
    for (let box: Element | null = element; box && box !== root.parentElement; box = box.parentElement)
      if (getComputedStyle(box).webkitLineClamp !== 'none') return true;
    return false;
  };

  const hiddenFromSight = (element: Element) => {
    for (let box: Element | null = element; box && box !== root; box = box.parentElement) {
      const { width, height } = box.getBoundingClientRect();
      const style = getComputedStyle(box);
      if (clips(style.overflowX) && (width <= 2 || height <= 2)) return true;
    }
    return false;
  };

  const CONTROL = 'button, a[href], input, textarea, [role="combobox"], [role="switch"], [role="tab"], [role="checkbox"]';
  const parts = [...root.querySelectorAll<HTMLElement>('*')].filter(
    (element) => !element.closest('svg') && shown(element) && !hiddenFromSight(element),
  );

  for (const element of parts) {
    if (element.matches(scrollsSideways) || !scrolls(getComputedStyle(element).overflowX)) continue;
    const hidden = element.scrollWidth - element.clientWidth;
    if (hidden > 1) problems.add(`"${label(element)}" scrolls sideways by ${String(hidden)}px`);
  }

  const placed = (element: HTMLElement | SVGElement, control: boolean, box: DOMRect) => {
    let { left, right, top, bottom } = box;
    let layer: Element = root;
    let sideways = false;
    let downwards = false;
    let floating = getComputedStyle(element).position === 'absolute';
    let position = getComputedStyle(element).position;
    if (['sticky', 'fixed'].includes(position)) layer = element;
    for (let frame = control ? element.parentElement : element; frame; frame = frame.parentElement) {
      const style = getComputedStyle(frame);
      const inset = /^inset\(0px (\S+)% 0px 0px\)$|^inset\(0px 0px 0px (\S+)%\)$/.exec(style.clipPath);
      if (inset) {
        const edge = frame.getBoundingClientRect();
        if (inset[1]) right = Math.min(right, edge.right - (edge.width * parseFloat(inset[1])) / 100);
        if (inset[2]) left = Math.max(left, edge.left + (edge.width * parseFloat(inset[2])) / 100);
      }
      if (position === 'fixed' && frame !== element) break;
      if (clips(style.overflowX) && !(position === 'absolute' && style.position === 'static')) {
        const edge = frame.getBoundingClientRect();
        if (scrolls(style.overflowX) && frame.scrollWidth > frame.clientWidth + 1) sideways = true;
        const cut = Math.max(edge.left - left, right - edge.right);
        if (cut > 1 && !sideways && !shortened(element)) problems.add(`"${label(element)}" is cut by ${String(Math.round(cut))}px`);
        left = Math.max(left, edge.left);
        right = Math.min(right, edge.right);
      }
      if (clips(style.overflowY) && !(position === 'absolute' && style.position === 'static')) {
        const edge = frame.getBoundingClientRect();
        const hidden = bottom - edge.bottom;
        if (scrolls(style.overflowY) && frame.scrollHeight > frame.clientHeight + 1) downwards = true;
        if (hidden > 2 && !downwards && !clamped(element))
          problems.add(`"${label(element)}" is cut by ${String(Math.round(hidden))}px at the bottom`);
        top = Math.max(top, edge.top);
        bottom = Math.min(bottom, edge.bottom);
      }
      if (
        frame !== element &&
        !sideways &&
        position !== 'absolute' &&
        parseFloat(style.borderLeftWidth) > 0 &&
        parseFloat(style.borderRightWidth) > 0
      ) {
        const edge = frame.getBoundingClientRect();
        if ((left < edge.left - 1 || right > edge.right + 1) && right - left > 1)
          problems.add(`"${label(element)}" leaves its box at the side`);
        const closed = parseFloat(style.borderTopWidth) > 0 && parseFloat(style.borderBottomWidth) > 0;
        if (closed && bottom > edge.bottom + 1 && top < bottom) problems.add(`"${label(element)}" leaves its box at the bottom`);
      }
      if (style.position === 'absolute' && frame !== root && layer === root) floating = true;
      if (style.position !== 'static') position = style.position;
      if (
        layer === root &&
        (['sticky', 'fixed'].includes(style.position) || frame.matches('[data-covers]')) &&
        root.contains(frame) &&
        frame !== root
      )
        layer = frame;
      if (frame === root) break;
    }
    if (!sideways && (left < -1 || right > window.innerWidth + 1)) problems.add(`"${label(element)}" leaves the screen`);
    if (!downwards && box.bottom > screenBottom + 1 && bottom > screenBottom + 1)
      problems.add(`"${label(element)}" leaves the screen at the bottom`);
    if (!downwards && box.top < screenTop - 1 && top < screenTop - 1) problems.add(`"${label(element)}" leaves the screen at the top`);
    if (right - left <= 1 || bottom - top <= 1) return [];
    return [{ element, control, floating, layer, left, right, top, bottom }];
  };
  const visibleParts = parts.flatMap((element) => {
    const control = element.matches(CONTROL);
    return [
      ...(control ? [placed(element, true, element.getBoundingClientRect())] : []),
      ...textLines(element).map((box) => placed(element, false, box)),
    ].flat();
  });

  const icons = [...root.querySelectorAll('svg')]
    .filter((icon) => shown(icon) && !hiddenFromSight(icon) && icon.getBoundingClientRect().width <= ICON)
    .flatMap((icon) => placed(icon, false, icon.getBoundingClientRect()));

  const overlay = (one: (typeof visibleParts)[number], other: (typeof visibleParts)[number]) =>
    one.floating &&
    one.control &&
    ((one.element.textContent.trim() === '' && !one.element.querySelector('svg')) || other.element.matches('input, textarea'));

  visibleParts.forEach((one, index) => {
    for (const other of visibleParts.slice(index + 1)) {
      if (one.layer !== other.layer || one.element.contains(other.element) || other.element.contains(one.element)) continue;
      if (overlay(one, other) || overlay(other, one)) continue;
      const wide = Math.min(one.right, other.right) - Math.max(one.left, other.left);
      const tall = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
      if (wide > 2 && tall > 3) problems.add(`"${label(one.element)}" overlaps "${label(other.element)}"`);
    }
  });
  for (const text of visibleParts.filter(({ control, floating }) => !control && !floating)) {
    for (const icon of icons.filter(({ floating, layer }) => !floating && layer === text.layer)) {
      const wide = Math.min(text.right, icon.right) - Math.max(text.left, icon.left);
      const tall = Math.min(text.bottom, icon.bottom) - Math.max(text.top, icon.top);
      if (wide > 2 && tall > 3) problems.add(`"${label(text.element)}" overlaps an icon`);
    }
  }
  for (const cell of [...root.querySelectorAll('td')].filter(shown)) {
    const { display, borderBottomWidth, borderRightWidth } = getComputedStyle(cell);
    if (display !== 'table-cell' && parseFloat(borderBottomWidth) + parseFloat(borderRightWidth) > 0)
      problems.add(`"${label(cell)}" has a table line inside a card`);
  }
  return [...problems];
}

export async function layoutProblems(page: Page): Promise<string[]> {
  await expect(page.getByText('Drawing the diagram')).toHaveCount(0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  return page.evaluate(findProblems, SCROLLS_SIDEWAYS);
}
