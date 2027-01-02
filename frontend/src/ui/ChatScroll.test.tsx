import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatScroll, useFollowLatest } from './ChatScroll';

const observers: (() => void)[] = [];
const resizeAll = () => observers.forEach((notify) => notify());

afterEach(() => {
  cleanup();
  observers.length = 0;
  vi.unstubAllGlobals();
});

function Chat() {
  const follow = useFollowLatest(1);
  return (
    <ChatScroll follow={follow}>
      <p>Hello</p>
    </ChatScroll>
  );
}

function scroll(log: HTMLElement, height: number, top: number) {
  Object.defineProperty(log, 'clientHeight', { configurable: true, value: height });
  Object.defineProperty(log, 'scrollHeight', { configurable: true, value: 1000 });
  log.scrollTop = top;
  act(() => {
    fireEvent.scroll(log);
  });
}

describe('ChatScroll', () => {
  it('stays at the latest message when the room for the chat shrinks', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(notify: () => void) {
          observers.push(notify);
        }
        observe() {}
        disconnect() {}
      },
    );
    render(<Chat />);
    const log = screen.getByRole('log');
    log.style.overflowY = 'auto';
    act(() => resizeAll());
    scroll(log, 400, 600);
    scroll(log, 100, 600);

    expect(screen.queryByRole('button', { name: 'Latest' })).toBeNull();
    expect(log.scrollTop).toBe(1000);

    scroll(log, 100, 200);
    expect(screen.getByRole('button', { name: 'Latest' })).toBeTruthy();
  });
});
