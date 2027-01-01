import { X } from 'lucide-react';
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
  type FocusEvent,
} from 'react';
import type { PrototypeRoute } from '@/domain/route';
import { RecordLink } from '@/features/linked-text/RecordLink';
import { BackRow, Button, PageHeadContext, Panel, WidthGrip, cx, focusRing, isKeyboardUser, useOverlay } from '@/ui';

export interface PaneSize {
  element: RefObject<HTMLElement | null>;
  width: number | null;
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

export interface HomePaneProps {
  title: ReactNode;
  note?: ReactNode;
  kind: string;
  link?: { label: string; to: PrototypeRoute };
  size?: PaneSize;
  footer?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

function NarrowBackRow({ onClose }: { onClose: () => void }) {
  const trailing = useContext(PageHeadContext)?.trailing;
  return (
    <div className="page-head-slot">
      <PageHeadContext value={null}>
        <BackRow destination="Home" onBack={onClose} trailing={trailing} />
      </PageHeadContext>
    </div>
  );
}

type PaneHeadProps = Pick<HomePaneProps, 'title' | 'note' | 'link' | 'onClose'> & { headingId: string; beside: boolean };

function PaneHead({ headingId, title, note, link, beside, onClose }: PaneHeadProps) {
  const Heading = beside ? 'h2' : 'h1';
  return (
    <div className="flex items-start justify-between gap-3 border-b border-divider px-4 py-3">
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <Heading id={headingId} className="text-style-heading">
          {title}
        </Heading>
        {note ? <p className="text-style-caption">{note}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {link ? (
          <RecordLink to={link.to} className="touch-target text-style-body whitespace-nowrap">
            {link.label}
          </RecordLink>
        ) : null}
        {beside ? (
          <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
            <X size={14} aria-hidden />
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function useQuietFocus() {
  const [quiet, setQuiet] = useState(() => !isKeyboardUser());
  const onBlur = ({ currentTarget }: FocusEvent) => {
    const leftTheWindowOnly = document.activeElement === currentTarget;
    if (!leftTheWindowOnly) setQuiet(false);
  };
  return { 'data-quiet': quiet ? '' : undefined, onBlur };
}

export function HomePane({ title, note, kind, link, size, footer, onClose, children }: HomePaneProps) {
  const headingId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const beside = size !== undefined;
  const quietFocus = useQuietFocus();
  useOverlay(true, onClose);
  useEffect(() => {
    scroller.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      ref={size?.element}
      aria-labelledby={headingId}
      style={size ? { width: size.width ?? 'calc(50% - 6px)' } : undefined}
      data-covers={beside ? undefined : ''}
      className={cx(
        'flex flex-col',
        beside
          ? 'sticky top-0 z-(--layer-sticky) h-[calc(100cqh-1.5rem)] max-w-full min-w-[min(100%,20rem)] justify-self-end bg-surface after:absolute after:inset-x-0 after:top-full after:h-6 after:bg-surface'
          : 'absolute inset-0 z-(--layer-sticky) bg-surface',
      )}>
      {size ? (
        <WidthGrip label={`the ${kind}`} onPointerDown={size.onPointerDown} onKeyDown={size.onKeyDown} />
      ) : (
        <NarrowBackRow onClose={onClose} />
      )}
      <div
        ref={scroller}
        tabIndex={-1}
        {...quietFocus}
        className={cx(
          'min-h-0 flex-1 overflow-y-auto overscroll-contain data-quiet:focus-visible:outline-none',
          !beside && 'px-3',
          focusRing,
        )}>
        <Panel className={cx('flex flex-col', beside ? 'min-h-full' : 'mb-3')}>
          <PaneHead headingId={headingId} title={title} note={note} link={link} beside={beside} onClose={onClose} />
          <div className="flex-1 p-4">{children}</div>
          {footer ? <div className="sticky bottom-0 rounded-b-panel border-t border-divider bg-surface-elevated p-3">{footer}</div> : null}
        </Panel>
      </div>
    </section>
  );
}
