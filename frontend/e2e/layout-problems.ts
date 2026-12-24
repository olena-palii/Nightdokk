import type { Page } from '@playwright/test';

const SCROLLS_SIDEWAYS = '[role="tablist"], [data-table-scroll], [role="img"], pre, .snap-x';

function findProblems(scrollsSideways: string): string[] {
  const popup = [...document.querySelectorAll<HTMLElement>('[data-popover], [role="dialog"], .port-map')].at(-1);
  const root = popup ?? document.body;
  const problems = new Set<string>();
  const label = (element: Element) => (element.getAttribute('aria-label') ?? element.textContent).trim().replace(/\s+/g, ' ').slice(0, 40);
  const clips = (value: string) => value !== 'visible';
  const scrolls = (value: string) => value === 'auto' || value === 'scroll';

  if (document.documentElement.scrollWidth > window.innerWidth) problems.add('the page scrolls sideways');
  if (popup) {
    const box = popup.getBoundingClientRect();
    if (box.left < -1 || box.top < -1 || box.right > window.innerWidth + 1 || box.bottom > window.innerHeight + 1)
      problems.add(`"${label(popup)}" leaves the screen`);
  }

  const shown = (element: Element) =>
    element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    element.getBoundingClientRect().width > 1 &&
    element.getBoundingClientRect().height > 1;

  const textLines = (element: Element) => {
    const range = document.createRange();
    return [...element.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE && node.nodeValue?.trim())
      .flatMap((node) => {
        range.selectNodeContents(node);
        return [...range.getClientRects()];
      });
  };

  const shortened = (element: Element) => {
    for (let box: Element | null = element; box && box !== root.parentElement; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.textOverflow === 'ellipsis' || style.webkitLineClamp !== 'none') return true;
    }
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

  const placed = (element: HTMLElement, control: boolean, box: DOMRect) => {
    let { left, right, top, bottom } = box;
    let layer: Element = root;
    let sideways = false;
    let position = getComputedStyle(element).position;
    if (['sticky', 'fixed', 'absolute'].includes(position)) layer = element;
    for (let frame = control ? element.parentElement : element; frame; frame = frame.parentElement) {
      const style = getComputedStyle(frame);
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
        if (
          hidden > 2 &&
          !scrolls(style.overflowY) &&
          !shortened(element) &&
          frame.scrollHeight > frame.clientHeight + 2 &&
          top < edge.bottom
        )
          problems.add(`"${label(element)}" is cut by ${String(Math.round(hidden))}px at the bottom`);
        top = Math.max(top, edge.top);
        bottom = Math.min(bottom, edge.bottom);
      }
      if (style.position !== 'static') position = style.position;
      if (layer === root && ['sticky', 'fixed', 'absolute'].includes(style.position) && root.contains(frame) && frame !== root)
        layer = frame;
      if (frame === root) break;
    }
    if (!sideways && (left < -1 || right > window.innerWidth + 1)) problems.add(`"${label(element)}" leaves the screen`);
    if (right - left <= 1 || bottom - top <= 1) return [];
    return [{ element, layer, left, right, top, bottom }];
  };
  const visibleParts = parts.flatMap((element) => {
    const control = element.matches(CONTROL);
    return [
      ...(control ? [placed(element, true, element.getBoundingClientRect())] : []),
      ...textLines(element).map((box) => placed(element, false, box)),
    ].flat();
  });

  visibleParts.forEach((one, index) => {
    for (const other of visibleParts.slice(index + 1)) {
      if (one.layer !== other.layer || one.element.contains(other.element) || other.element.contains(one.element)) continue;
      const wide = Math.min(one.right, other.right) - Math.max(one.left, other.left);
      const tall = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
      if (wide > 2 && tall > 3) problems.add(`"${label(one.element)}" overlaps "${label(other.element)}"`);
    }
  });
  return [...problems];
}

export async function layoutProblems(page: Page): Promise<string[]> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  });
  return page.evaluate(findProblems, SCROLLS_SIDEWAYS);
}
