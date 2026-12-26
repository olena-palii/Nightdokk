import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from './Button';

const GAP = 12;

export interface CarouselProps {
  heading: ReactNode;
  itemsName: string;
  minItemWidth: number;
  items: readonly { key: string; content: ReactNode }[];
}

function useFitting(minItemWidth: number) {
  const row = useRef<HTMLDivElement>(null);
  const [fitting, setFitting] = useState(1);
  useLayoutEffect(() => {
    const box = row.current;
    if (!box) return undefined;
    const measure = () => setFitting(Math.max(1, Math.floor((box.clientWidth + GAP) / (minItemWidth + GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [minItemWidth]);
  return { row, fitting };
}

export function Carousel({ heading, itemsName, minItemWidth, items }: CarouselProps) {
  const { row, fitting } = useFitting(minItemWidth);
  const [start, setStart] = useState(0);
  const total = items.length;
  const columns = Math.max(1, Math.min(fitting, total));
  const pages = Math.ceil(total / columns);
  const page = Math.min(Math.floor(start / columns), pages - 1);
  const shown = items.slice(page * columns, (page + 1) * columns);
  const move = (by: number) => setStart(((page + by + pages) % pages) * columns);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {heading}
        {pages > 1 && (
          <div className="ml-auto flex items-center gap-2">
            <Button size="sm" aria-label={`Previous page of ${itemsName}`} onClick={() => move(-1)}>
              <ChevronLeft size={16} aria-hidden />
            </Button>
            <span role="status" className="text-style-caption tabular-nums">
              Page {page + 1} of {pages}
            </span>
            <Button size="sm" aria-label={`Next page of ${itemsName}`} onClick={() => move(1)}>
              <ChevronRight size={16} aria-hidden />
            </Button>
          </div>
        )}
      </div>
      <div ref={row} className="grid" style={{ gap: GAP, gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))` }}>
        {shown.map(({ key, content }) => (
          <div key={key} className="min-w-0">
            {content}
          </div>
        ))}
      </div>
    </div>
  );
}
