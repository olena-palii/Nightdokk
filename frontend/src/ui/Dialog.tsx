import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { cx } from './cx';
import { focusEdge, useDialogFocus } from './dialogFocus';

export interface DialogProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

export function Dialog({ open, ...rest }: DialogProps) {
  return open ? <OpenDialog {...rest} /> : null;
}

function OpenDialog({ title, onClose, children, footer, className }: Omit<DialogProps, 'open'>) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(
    <div
      data-popover-root
      data-dialog-backdrop
      className="fixed inset-0 z-(--layer-dialog) flex items-center justify-center bg-overlay px-4 pt-[calc(1rem+var(--visible-top,0px))] pb-[calc(1rem+var(--covered-bottom,0px))]"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}>
      <span tabIndex={0} aria-hidden="true" onFocus={() => focusEdge(panel.current, 'last')} />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx(
          'flex max-h-[calc(var(--visible-height,100dvh)-2rem)] w-full max-w-lg flex-col overflow-hidden border outline-none rounded-overlay border-(--token-overlay-edge) bg-surface-elevated shadow-overlay',
          className,
        )}>
        <div className="flex shrink-0 items-center justify-between border-b border-divider px-4 py-3">
          <h2 id={titleId} className="text-style-heading">
            {title}
          </h2>
          <Button variant="ghost" size="sm" aria-label="Close dialog" onClick={onClose}>
            ✕
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 has-[[data-dialog-actions]]:scroll-pb-16">{children}</div>
        {footer ? <div className="flex shrink-0 items-center justify-end gap-2 border-t border-divider px-4 py-3">{footer}</div> : null}
      </div>
      <span tabIndex={0} aria-hidden="true" onFocus={() => focusEdge(panel.current, 'first')} />
    </div>,
    document.body,
  );
}

export function DialogActions({ children }: { children: ReactNode }) {
  return (
    <div
      data-dialog-actions
      className="sticky -bottom-4 -mx-4 -mb-4 mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-divider bg-surface-elevated px-4 py-3">
      {children}
    </div>
  );
}
