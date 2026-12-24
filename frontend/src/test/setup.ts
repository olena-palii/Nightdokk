import '@testing-library/jest-dom/vitest';

HTMLElement.prototype.scrollIntoView = () => {};

globalThis.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};

Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
window.matchMedia = (query: string): MediaQueryList => {
  const width = /\((max|min)-width:\s*(\d+)px\)/.exec(query);
  const matches = width ? (width[1] === 'max' ? window.innerWidth <= Number(width[2]) : window.innerWidth >= Number(width[2])) : false;
  return {
    matches,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  } as unknown as MediaQueryList;
};
