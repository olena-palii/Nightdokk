import { useEffect } from 'react';

export interface RowItem {
  id: string;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  return Boolean(target.closest('[role="dialog"], [role="tablist"], [role="menu"]'));
}

function nextRowIndex(rows: readonly RowItem[], selectedId: string | undefined, key: 'ArrowUp' | 'ArrowDown'): number {
  const currentIdx = rows.findIndex((row) => row.id === selectedId);
  if (key === 'ArrowDown') return currentIdx < 0 ? 0 : Math.min(rows.length - 1, currentIdx + 1);
  return currentIdx <= 0 ? 0 : currentIdx - 1;
}

function arrowKey(event: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | null {
  if (event.altKey || event.ctrlKey || event.metaKey || isEditableTarget(event.target)) return null;
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') return event.key;
  return null;
}

function ownsArrowKeys(container: HTMLElement, hasSelection: boolean): boolean {
  const focused = document.activeElement;
  if (container.contains(focused)) return true;
  return hasSelection && (focused === null || focused === document.body);
}

export function useArrowNavigation(
  containerRef: React.RefObject<HTMLDivElement | null>,
  rows: readonly RowItem[],
  selectedId: string | undefined,
  onSelect: ((id: string) => void) | undefined,
) {
  useEffect(() => {
    if (rows.length === 0 || !onSelect) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const key = arrowKey(event);
      if (!key) return;
      const container = containerRef.current;
      if (!container || !ownsArrowKeys(container, selectedId !== undefined)) return;
      const nextRow = rows[nextRowIndex(rows, selectedId, key)];
      if (!nextRow || nextRow.id === selectedId) return;
      event.preventDefault();
      onSelect(nextRow.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [containerRef, rows, selectedId, onSelect]);

  useEffect(() => {
    containerRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [containerRef, selectedId]);
}
