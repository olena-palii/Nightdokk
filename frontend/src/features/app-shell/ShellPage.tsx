import { Activity, useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useKeptScroll } from '@/features/page-history/useKeptScroll';
import { PageHeadContext } from '@/ui';
import { FocusToggle } from '@/features/focus-mode/FocusToggle';

export interface ShellPageContent {
  id: string;
  className: string;
  content: ReactNode;
  scrollResetKey?: string;
}

function PageBody({ className, content, scrollResetKey }: Omit<ShellPageContent, 'id'>) {
  const page = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [headElement, setHeadElement] = useState<HTMLElement | null>(null);
  const keepHeadSlot = useCallback((slot: HTMLElement | null) => {
    if (slot) setHeadElement(slot);
  }, []);
  const headSlot = useMemo(() => ({ element: headElement, trailing: <FocusToggle /> }), [headElement]);

  useLayoutEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [scrollResetKey]);

  useKeptScroll(page);

  return (
    <div ref={page} className="workspace-page">
      <div ref={keepHeadSlot} className="page-head-slot" />
      <PageHeadContext value={headSlot}>
        <div ref={area} className="workspace-scroll">
          <main className={className}>{content}</main>
        </div>
      </PageHeadContext>
    </div>
  );
}

export function ShellPage({ shown, ...page }: Omit<ShellPageContent, 'id'> & { shown: boolean }) {
  return (
    <Activity mode={shown ? 'visible' : 'hidden'}>
      <PageBody {...page} />
    </Activity>
  );
}
