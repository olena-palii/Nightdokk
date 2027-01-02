import { ArrowDown } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';
import { cx } from './cx';

export function scrollerOf(log: HTMLElement): HTMLElement {
  for (let element: HTMLElement | null = log; element; element = element.parentElement) {
    if (['auto', 'scroll'].includes(getComputedStyle(element).overflowY)) return element;
  }
  return log;
}

export function useFollowLatest(length: number) {
  const history = useRef<HTMLDivElement>(null);
  const opened = useRef(false);
  const [readingHistory, setReadingHistory] = useState(false);
  const reading = useRef(false);
  const height = useRef(0);

  function jumpToLatest() {
    if (!history.current?.clientHeight) return;
    const scroller = scrollerOf(history.current);
    scroller.scrollTop = scroller.scrollHeight;
  }

  useLayoutEffect(() => {
    reading.current = readingHistory;
    if (!readingHistory) jumpToLatest();
  }, [length, readingHistory]);

  useEffect(() => {
    const log = history.current;
    if (!log || readingHistory) return undefined;
    let watched: Element | null = null;
    const observer = new ResizeObserver(() => {
      const scroller = scrollerOf(log);
      if (scroller !== watched) observer.observe((watched = scroller));
      height.current = scroller.clientHeight;
      jumpToLatest();
      opened.current = true;
    });
    observer.observe(log);
    for (const child of log.children) observer.observe(child);
    return () => observer.disconnect();
  }, [readingHistory, length]);

  useEffect(() => {
    const onScroll = ({ target }: Event) => {
      if (!opened.current || !history.current?.clientHeight) return;
      const scroller = scrollerOf(history.current);
      if (target !== scroller) return;
      const resized = height.current !== 0 && height.current !== scroller.clientHeight;
      height.current = scroller.clientHeight;
      if (resized && !reading.current) jumpToLatest();
      else setReadingHistory(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop > 24);
    };
    document.addEventListener('scroll', onScroll, true);
    return () => document.removeEventListener('scroll', onScroll, true);
  }, []);

  return { history, readingHistory, setReadingHistory, jumpToLatest };
}

export type FollowLatest = ReturnType<typeof useFollowLatest>;

export function ChatScroll({
  follow,
  label = 'Conversation',
  className,
  frameClassName,
  children,
}: {
  follow: FollowLatest;
  label?: string;
  className?: string;
  frameClassName?: string;
  children: ReactNode;
}) {
  const { history, readingHistory, jumpToLatest } = follow;
  return (
    <div className={cx('relative', frameClassName)}>
      <div
        ref={history}
        role="log"
        aria-label={label}
        tabIndex={0}
        onLoadCapture={() => {
          if (!readingHistory) jumpToLatest();
        }}
        className={cx('space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain pr-2 pb-2', className)}>
        {children}
      </div>
      {readingHistory && (
        <Button size="sm" onClick={jumpToLatest} className="chat-latest absolute bottom-1 left-1/2 -translate-x-1/2 shadow-overlay">
          <ArrowDown size={14} />
          Latest
        </Button>
      )}
    </div>
  );
}
