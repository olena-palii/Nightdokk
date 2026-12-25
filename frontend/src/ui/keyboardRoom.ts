const WAIT_MS = 1000;
const STORAGE_KEY = 'nightdokk:keyboard';
const FIELD = 'input:not([type="file"], [type="checkbox"], [type="radio"], [type="range"]), textarea';

export const KEYBOARD_PX = 40;

let expected = 0;

export const layoutHeight = () => Math.max(window.innerHeight, document.documentElement.clientHeight);

export function seenHeight(): number {
  const seen = window.visualViewport;
  return seen ? Math.round(seen.height * seen.scale) : layoutHeight();
}

export const isTouch = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

export const expectedKeyboard = () => expected;

const storageKey = () => `${STORAGE_KEY}:${String(window.innerWidth)}`;

function lastKeyboard(): number {
  try {
    const height = Number(window.localStorage.getItem(storageKey()));
    return height >= KEYBOARD_PX && height < layoutHeight() * 0.7 ? height : 0;
  } catch {
    return 0;
  }
}

function rememberKeyboard(height: number): void {
  try {
    window.localStorage.setItem(storageKey(), String(height));
  } catch {
    return;
  }
}

export function startKeyboardRoom(update: () => void, showFocusedField: () => void): void {
  let wait = 0;
  const expect = (height: number) => {
    window.clearTimeout(wait);
    if (height === expected) return;
    expected = height;
    update();
  };
  const covered = () => layoutHeight() - seenHeight();

  document.addEventListener('focusin', ({ target }) => {
    if (!(target instanceof Element && target.matches(FIELD)) || !isTouch() || covered() >= KEYBOARD_PX) return;
    expect(lastKeyboard());
    if (expected === 0) return;
    showFocusedField();
    wait = window.setTimeout(() => {
      rememberKeyboard(0);
      expect(0);
    }, WAIT_MS);
  });
  document.addEventListener('focusout', () => expect(0));
  window.addEventListener('resize', () => expect(0));
  window.visualViewport?.addEventListener('resize', () => {
    if (covered() < KEYBOARD_PX) return;
    if (document.activeElement?.matches(FIELD)) rememberKeyboard(covered());
    expect(0);
  });
}
