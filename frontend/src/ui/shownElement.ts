function isShown(element: Element): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    if (getComputedStyle(node).display === 'none') return false;
  }
  return true;
}

export function shownElement(selector: string): Element | null {
  return [...document.querySelectorAll(selector)].find(isShown) ?? null;
}
