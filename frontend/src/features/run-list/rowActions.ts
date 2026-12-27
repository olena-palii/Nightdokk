import { useEffect } from 'react';
import type { Run } from '@/domain/types';

export interface RowActions {
  onSelect: (runId: string) => void;
  onOpenPr: (runId: string) => void;
  onShowUncommitted: (runId: string) => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true;
  return Boolean(target.closest('[role="dialog"], [role="tablist"], [role="menu"]'));
}

function nextRunIndex(runs: readonly Run[], selectedRunId: string | undefined, key: 'ArrowUp' | 'ArrowDown'): number {
  const currentIdx = runs.findIndex((run) => run.id === selectedRunId);
  if (key === 'ArrowDown') return currentIdx < 0 ? 0 : Math.min(runs.length - 1, currentIdx + 1);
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
  runs: readonly Run[],
  selectedRunId: string | undefined,
  onSelect: (runId: string) => void,
) {
  useEffect(() => {
    if (runs.length === 0) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      const key = arrowKey(event);
      if (!key) return;
      const container = containerRef.current;
      if (!container || !ownsArrowKeys(container, selectedRunId !== undefined)) return;
      const nextRun = runs[nextRunIndex(runs, selectedRunId, key)];
      if (!nextRun || nextRun.id === selectedRunId) return;
      event.preventDefault();
      onSelect(nextRun.id);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [containerRef, runs, selectedRunId, onSelect]);

  useEffect(() => {
    containerRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [containerRef, selectedRunId]);
}
