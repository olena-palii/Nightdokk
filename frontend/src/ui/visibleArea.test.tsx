import { afterEach, expect, it, vi } from 'vitest';
import { rowsThatFit, startVisibleArea, visibleArea } from './visibleArea';

const SCREEN = window.innerHeight;

function see(view: { height: number; offsetTop?: number; scale?: number }) {
  vi.stubGlobal('visualViewport', { offsetTop: 0, scale: 1, ...view });
}

afterEach(() => vi.unstubAllGlobals());

it('is the whole window without a keyboard', () => {
  expect(visibleArea()).toEqual({ top: 0, bottom: SCREEN, height: SCREEN, width: 1440 });
  see({ height: SCREEN - 15 });
  expect(visibleArea()).toEqual({ top: 0, bottom: SCREEN, height: SCREEN, width: 1440 });
});

it('is the part above the keyboard, where the browser moved it', () => {
  see({ height: SCREEN - 400, offsetTop: 150 });
  expect(visibleArea()).toEqual({ top: 150, bottom: SCREEN - 250, height: SCREEN - 400, width: 1440 });
  see({ height: SCREEN - 400, offsetTop: 900 });
  expect(visibleArea().bottom).toBe(SCREEN);
});

it('does not take a pinch zoom for a keyboard', () => {
  see({ height: SCREEN / 2, offsetTop: 100, scale: 2 });
  expect(visibleArea()).toEqual({ top: 0, bottom: SCREEN, height: SCREEN, width: 1440 });
});

it('limits a long draft only while the keyboard covers the page', () => {
  expect(rowsThatFit(10, 20)).toBe(10);
  see({ height: 340 });
  expect(rowsThatFit(10, 20)).toBe(4);
});

it('shows the field again when the keyboard shrinks the window as expected, and leaves the page alone when it closes', () => {
  const KEYBOARD = 300;
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('requestAnimationFrame', (draw: () => void) => draw());
  window.localStorage.setItem(`nightdokk:keyboard:${String(window.innerWidth)}`, String(KEYBOARD));
  const field = document.body.appendChild(document.createElement('input'));
  const show = vi.fn();
  field.scrollIntoView = show;
  const resizeTo = (height: number) => {
    show.mockClear();
    vi.stubGlobal('innerHeight', height);
    window.dispatchEvent(new Event('resize'));
  };
  startVisibleArea();
  field.focus();
  expect(document.documentElement).toHaveAttribute('data-keyboard');
  resizeTo(SCREEN - KEYBOARD);
  expect(show).toHaveBeenCalled();
  resizeTo(SCREEN);
  expect(show).not.toHaveBeenCalled();
});
