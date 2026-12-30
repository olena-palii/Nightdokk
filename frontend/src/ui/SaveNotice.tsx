import { Ban, Check, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { cx, focusRing } from './cx';

export interface SavedChange {
  key: string;
  message: string;
  refused?: boolean;
  undo?: () => void;
}

const SHOWN_FOR_MS = 5000;

const SaveNoticeContext = createContext<(change: SavedChange) => void>(() => undefined);

export const useSaveNotice = () => useContext(SaveNoticeContext);

function useNoticeState() {
  const [notice, setNotice] = useState<SavedChange | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current);
    setNotice(null);
  }, []);
  const hold = useCallback(() => window.clearTimeout(timer.current), []);
  const release = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setNotice(null), SHOWN_FOR_MS);
  }, []);
  const notify = useCallback(
    (change: SavedChange) => {
      setNotice((current) => (current?.key === change.key ? { ...change, undo: current.undo } : change));
      release();
    },
    [release],
  );
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return { notice, notify, dismiss, hold, release };
}

function NoticeMark({ refused }: { refused: boolean }) {
  const Icon = refused ? Ban : Check;
  return (
    <span
      className={cx(
        'inline-flex size-5 shrink-0 rounded-mark items-center justify-center',
        refused ? 'bg-danger-soft text-danger-text' : 'bg-success-soft text-success-text',
      )}>
      <Icon aria-hidden="true" className="size-3.5" />
    </span>
  );
}

export function SaveNoticeProvider({ children }: { children: ReactNode }) {
  const { notice, notify, dismiss, hold, release } = useNoticeState();
  const value = useMemo(() => notify, [notify]);
  return (
    <SaveNoticeContext.Provider value={value}>
      {children}
      {createPortal(
        <div
          role="status"
          className="pointer-events-none fixed inset-x-0 bottom-[calc(1.25rem+var(--covered-bottom,0px))] z-(--layer-dialog) flex justify-center px-4">
          {notice ? (
            <div
              onMouseEnter={hold}
              onMouseLeave={release}
              onFocus={hold}
              onBlur={release}
              className="pointer-events-auto flex max-w-full items-center gap-3 border rounded-overlay border-(--token-overlay-edge) bg-surface-elevated py-2 pr-2 pl-3 shadow-overlay">
              <NoticeMark refused={notice.refused ?? false} />
              <span className={cx('min-w-0 text-style-body text-text', notice.refused ? 'wrap-anywhere' : 'truncate')}>
                {notice.message}
              </span>
              {notice.undo ? (
                <Button
                  size="sm"
                  onClick={() => {
                    notice.undo?.();
                    dismiss();
                  }}>
                  Undo
                </Button>
              ) : null}
              <button
                type="button"
                aria-label="Close"
                onClick={dismiss}
                className={cx(
                  'inline-flex size-7 cursor-pointer items-center justify-center text-text-muted hover:text-heading',
                  focusRing,
                )}>
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
          ) : null}
        </div>,
        document.body,
      )}
    </SaveNoticeContext.Provider>
  );
}
