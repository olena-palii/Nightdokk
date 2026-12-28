import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

interface Scrolled {
  element: Element;
  left: number;
  top: number;
}

function canScroll(element: Element): boolean {
  return element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
}

function placesIn(page: Element): Scrolled[] {
  return [...page.querySelectorAll('*')]
    .filter(canScroll)
    .map((element) => ({ element, left: element.scrollLeft, top: element.scrollTop }));
}

function scrollBack(scrolled: readonly Scrolled[]) {
  for (const { element, left, top } of scrolled) {
    element.scrollLeft = left;
    element.scrollTop = top;
  }
}

export function useKeptScroll(page: RefObject<HTMLElement | null>) {
  const scrolled = useRef<readonly Scrolled[]>([]);

  useLayoutEffect(() => {
    const shown = page.current;
    if (!shown) return undefined;
    scrollBack(scrolled.current);
    return () => {
      scrolled.current = placesIn(shown);
    };
  }, [page]);

  useEffect(() => scrollBack(scrolled.current), []);
}
