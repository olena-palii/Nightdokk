import { useCallback, useEffect, useRef, type RefObject } from 'react';
import type { NeedsYouItem } from '@/features/home-lists/homeLists';

interface HomeFocus {
  scope: string;
  home: RefObject<HTMLElement | null>;
  detail: string | null;
  waiting: readonly NeedsYouItem[];
  openedAt: number;
  fallback: string;
  onClose: () => void;
}

export function useHomeFocus({ scope, home, detail, waiting, openedAt, fallback, onClose }: HomeFocus) {
  const row = useRef<string | null>(null);
  const pending = useRef<{ detail: string; at: number } | null>(null);
  const shown = useRef(scope);
  useEffect(() => {
    if (shown.current === scope) return;
    shown.current = scope;
    pending.current = null;
    row.current = null;
    if (detail) onClose();
  }, [scope, detail, onClose]);
  useEffect(() => {
    if (!detail) {
      pending.current = null;
      return;
    }
    if (openedAt >= 0) pending.current = { detail, at: openedAt };
    else if (pending.current?.detail === detail) {
      row.current = waiting[Math.min(pending.current.at, waiting.length - 1)]?.id ?? fallback;
      pending.current = null;
      onClose();
    }
  }, [detail, waiting, openedAt, fallback, onClose]);
  useEffect(() => {
    if (detail || !row.current) return;
    const key = CSS.escape(row.current);
    row.current = null;
    home.current?.querySelector<HTMLElement>(`[data-home-row="${key}"] button, [data-home-row="${key}"][tabindex]`)?.focus();
  }, [home, detail]);
  return useCallback((id: string) => {
    row.current = id;
  }, []);
}
