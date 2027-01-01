import { X } from 'lucide-react';
import { useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { BackRow, Button, PageHeadContext, Panel, cx, focusRing, useOverlay } from '@/ui';

export interface HomePaneProps {
  title: ReactNode;
  note?: string;
  beside: boolean;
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

export function HomePane({ title, note, beside, footer, onClose, children }: HomePaneProps) {
  const headingId = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const Heading = beside ? 'h2' : 'h1';
  useOverlay(true, onClose);
  useEffect(() => {
    scroller.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      aria-labelledby={headingId}
      data-covers={beside ? undefined : ''}
      className={cx(
        'flex flex-col',
        beside ? 'sticky top-0 h-[calc(100cqh-1.5rem)] min-w-0 flex-1 basis-0' : 'absolute inset-0 z-(--layer-sticky) bg-surface',
      )}>
      {beside ? null : <NarrowBackRow onClose={onClose} />}
      <div ref={scroller} tabIndex={-1} className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain', !beside && 'px-3', focusRing)}>
        <Panel className={cx('flex flex-col', beside ? 'min-h-full' : 'mb-3')}>
          <div className="flex items-start justify-between gap-3 border-b border-divider px-4 py-3">
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <Heading id={headingId} className="text-style-heading">
                {title}
              </Heading>
              {note ? <p className="text-style-caption">{note}</p> : null}
            </div>
            {beside ? (
              <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}>
                <X size={14} aria-hidden />
              </Button>
            ) : null}
          </div>
          <div className="flex-1 p-4">{children}</div>
          {footer ? <div className="sticky bottom-0 rounded-b-panel border-t border-divider bg-surface-elevated p-3">{footer}</div> : null}
        </Panel>
      </div>
    </section>
  );
}
