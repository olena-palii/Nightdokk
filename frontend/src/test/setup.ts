import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

afterEach(cleanup);

afterAll(function leaveNothingForTheNextFile() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  document.body.replaceChildren();
  for (const name of document.documentElement.getAttributeNames()) document.documentElement.removeAttribute(name);
});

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
