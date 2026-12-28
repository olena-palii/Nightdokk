import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useReadingModeState } from './readingMode';

const STORAGE_KEY = 'nightdokk:reading-page';

afterEach(() => window.sessionStorage.clear());

function press(key: string, target: Element = document.body) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

describe('useReadingModeState', () => {
  it('starts in normal mode and switches on and off', () => {
    const { result } = renderHook(() => useReadingModeState('knowledge'));
    expect(result.current.reading).toBe(false);
    act(() => result.current.setReading(true));
    expect(result.current.reading).toBe(true);
    expect(result.current.moved).toBe(true);
    act(() => result.current.setReading(false));
    expect(result.current.reading).toBe(false);
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('is kept for the tab, so a reload of the same page stays in reading mode', () => {
    const first = renderHook(() => useReadingModeState('knowledge'));
    act(() => first.result.current.setReading(true));
    first.unmount();
    const reloaded = renderHook(() => useReadingModeState('knowledge'));
    expect(reloaded.result.current.reading).toBe(true);
    expect(reloaded.result.current.moved).toBe(false);
  });

  it('ends when the reader leaves the page, and does not come back on return', () => {
    const { result, rerender } = renderHook(({ page }) => useReadingModeState(page), { initialProps: { page: 'knowledge' } });
    act(() => result.current.setReading(true));
    rerender({ page: 'agents' });
    expect(result.current.reading).toBe(false);
    rerender({ page: 'knowledge' });
    expect(result.current.reading).toBe(false);
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('ignores a value stored for another page', () => {
    window.sessionStorage.setItem(STORAGE_KEY, 'boards');
    const { result } = renderHook(() => useReadingModeState('knowledge'));
    expect(result.current.reading).toBe(false);
  });

  it('leaves reading mode on Escape, unless the key belongs to the manager chat or a dialog', () => {
    const { result } = renderHook(() => useReadingModeState('knowledge'));
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    act(() => result.current.setReading(true));
    press('Enter');
    press('Escape');
    expect(result.current.reading).toBe(true);
    dialog.remove();
    press('Escape');
    expect(result.current.reading).toBe(false);
  });

  it('leaves reading mode on Escape while a dialog of a hidden page is still in the document', () => {
    const { result } = renderHook(() => useReadingModeState('knowledge'));
    const backdrop = document.body.appendChild(document.createElement('div'));
    backdrop.appendChild(document.createElement('div')).setAttribute('role', 'dialog');
    act(() => result.current.setReading(true));
    press('Escape');
    expect(result.current.reading).toBe(true);
    backdrop.style.display = 'none';
    press('Escape');
    expect(result.current.reading).toBe(false);
  });

  it('leaves Escape to a field that is being edited', () => {
    const { result } = renderHook(() => useReadingModeState('knowledge'));
    const field = document.body.appendChild(document.createElement('input'));
    act(() => result.current.setReading(true));
    press('Escape', field);
    expect(result.current.reading).toBe(true);
    field.remove();
    press('Escape');
    expect(result.current.reading).toBe(false);
  });
});
