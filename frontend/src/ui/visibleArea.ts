import { expectedKeyboard, isTouch, KEYBOARD_PX, layoutHeight, seenHeight, startKeyboardRoom } from './keyboardRoom';

const SHORT_PX = 480;
const ZOOMED = 1.01;
const TOUCH_SHORT_PX = 560;
const DRAFT_SHARE = 0.25;

export interface VisibleArea {
  top: number;
  bottom: number;
  height: number;
  width: number;
}

export function visibleArea(): VisibleArea {
  const layout = layoutHeight();
  const seen = window.visualViewport;
  const height = seenHeight();
  const width = window.innerWidth;
  if (!seen || layout - height < KEYBOARD_PX) {
    const room = layout - expectedKeyboard();
    return { top: 0, bottom: room, height: room, width };
  }
  const top = seen.scale > ZOOMED ? 0 : Math.round(Math.min(Math.max(seen.offsetTop, 0), layout - height));
  return { top, bottom: top + height, height, width };
}

export function rowsThatFit(maxRows: number, lineHeight: number): number {
  const { height } = visibleArea();
  if (height === layoutHeight() && !(isTouch() && height <= TOUCH_SHORT_PX)) return maxRows;
  return Math.min(maxRows, Math.max(2, Math.floor((height * DRAFT_SHARE) / lineHeight)));
}

function showFocusedField() {
  const field = document.activeElement;
  if (field?.matches('input, textarea')) field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function startVisibleArea(): void {
  const root = document.documentElement;
  let last = '';
  const update = () => {
    const { top, bottom, height } = visibleArea();
    const key = `${String(top)} ${String(height)} ${String(layoutHeight())}`;
    if (key === last) return;
    const [, lastHeight = 0, lastLayout = 0] = last.split(' ').map(Number);
    const lostRoom = height < lastHeight || layoutHeight() < lastLayout;
    last = key;
    root.toggleAttribute('data-short', height <= SHORT_PX);
    const covered = height < layoutHeight();
    root.toggleAttribute('data-keyboard', covered);
    for (const [name, value] of [
      ['--visible-top', top],
      ['--visible-height', height],
      ['--covered-bottom', layoutHeight() - bottom],
    ] as const) {
      if (covered) root.style.setProperty(name, `${String(value)}px`);
      else root.style.removeProperty(name);
    }
    if (lostRoom) requestAnimationFrame(showFocusedField);
  };
  update();
  startKeyboardRoom(update, showFocusedField);
  window.addEventListener('resize', update);
  window.visualViewport?.addEventListener('resize', update);
  window.visualViewport?.addEventListener('scroll', update);
}
