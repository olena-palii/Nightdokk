import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';

export interface Dependency {
  from: string;
  to: string;
  adjacent: boolean;
}

const HEAD_PX = 7;
const CORNER_PX = 5;
const FIRST_LANE_PX = 9;
const LANE_PX = 5;
const LANES = 5;
const ENTRY_PX = 14;
const ABOVE_PX = 6;

type Point = readonly [x: number, y: number];

function px(value: number): string {
  return value.toFixed(1);
}

function roundedPath(points: readonly Point[]): string {
  const [first, ...rest] = points.filter((point, index) => index === 0 || point.join() !== points[index - 1]?.join());
  if (!first) return '';
  let path = `M${px(first[0])} ${px(first[1])}`;
  let previous = first;
  rest.forEach((corner, index) => {
    const next = rest[index + 1];
    if (!next) {
      path += `L${px(corner[0])} ${px(corner[1])}`;
      return;
    }
    const towards = (point: Point): Point => {
      const [dx, dy] = [point[0] - corner[0], point[1] - corner[1]];
      const length = Math.abs(dx) + Math.abs(dy);
      const cut = Math.min(CORNER_PX, length / 2) / (length || 1);
      return [corner[0] + dx * cut, corner[1] + dy * cut];
    };
    const [before, after] = [towards(previous), towards(next)];
    path += `L${px(before[0])} ${px(before[1])}Q${px(corner[0])} ${px(corner[1])} ${px(after[0])} ${px(after[1])}`;
    previous = corner;
  });
  return path;
}

function arrowPath(area: HTMLElement, { from, to, adjacent }: Dependency, lane: number): string | null {
  const card = (id: string) => area.querySelector(`[data-plan-card="${CSS.escape(id)}"]`)?.getBoundingClientRect();
  const [start, end] = [card(from), card(to)];
  if (!start || !end) return null;
  const box = area.getBoundingClientRect();
  const middle = (rect: DOMRect) => rect.top + rect.height / 2 - box.top;
  const [fromY, toY] = [middle(start), middle(end)];
  const startX = start.right - box.left;
  const tip = end.left - box.left - 1;
  const turn = startX + FIRST_LANE_PX + (lane % LANES) * LANE_PX;
  const finish: Point = [tip, toY];
  if (adjacent)
    return roundedPath(Math.abs(fromY - toY) < 1 ? [[startX, toY], finish] : [[startX, fromY], [turn, fromY], [turn, toY], finish]);
  const above = end.top - box.top - ABOVE_PX;
  return roundedPath([[startX, fromY], [turn, fromY], [turn, above], [tip - ENTRY_PX, above], [tip - ENTRY_PX, toY], finish]);
}

export interface DependencyPaths {
  before: ReadonlySet<string>;
  after: ReadonlySet<string>;
}

interface Arrow {
  id: string;
  path: string;
  ends: readonly string[];
}

function arrowsIn(area: HTMLElement, dependencies: readonly Dependency[]): Arrow[] {
  const sources = [...new Set(dependencies.map(({ from }) => from))];
  return dependencies.flatMap((dependency) => {
    const { from, to } = dependency;
    const path = arrowPath(area, dependency, sources.indexOf(from));
    return path ? [{ id: `${from} ${to}`, path, ends: [from, to] }] : [];
  });
}

function ArrowHead({ id, className }: { id: string; className: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 8 8"
      refX="8"
      refY="4"
      markerUnits="userSpaceOnUse"
      markerWidth={HEAD_PX}
      markerHeight={HEAD_PX}
      orient="auto">
      <path d="M0 0L8 4L0 8z" className={className} />
    </marker>
  );
}

type ArrowLook = 'plain' | 'before' | 'after' | 'aside';

const HEADS = { plain: 'fill-text-muted', before: 'fill-highlight-border', after: 'fill-danger' };

const LINES: Record<ArrowLook, { className: string; width: number; head: keyof typeof HEADS }> = {
  plain: { className: 'stroke-text-muted', width: 1.25, head: 'plain' },
  before: { className: 'stroke-highlight-border', width: 2, head: 'before' },
  after: { className: 'stroke-danger', width: 2, head: 'after' },
  aside: { className: 'stroke-text-muted opacity-20', width: 1.25, head: 'plain' },
};

function lookOf({ ends }: Arrow, paths: DependencyPaths | null): ArrowLook {
  if (!paths) return 'plain';
  if (ends.every((id) => paths.before.has(id))) return 'before';
  return ends.every((id) => paths.after.has(id)) ? 'after' : 'aside';
}

export function DependencyArrows({ dependencies, paths }: { dependencies: readonly Dependency[]; paths: DependencyPaths | null }) {
  const id = useId();
  const headId = (head: keyof typeof HEADS) => `${id}-${head}`;
  const svg = useRef<SVGSVGElement>(null);
  const [arrows, setArrows] = useState<readonly Arrow[]>([]);

  const draw = useCallback(() => {
    const element = svg.current?.parentElement;
    if (!element) return;
    const next = arrowsIn(element, dependencies);
    setArrows((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
  }, [dependencies]);

  useLayoutEffect(draw);

  useLayoutEffect(() => {
    const element = svg.current?.parentElement;
    if (!element) return undefined;
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [draw]);

  const looks = arrows.map((arrow) => ({ arrow, look: lookOf(arrow, paths) }));
  const isOnPath = ({ look }: { look: ArrowLook }) => look === 'before' || look === 'after';
  const drawn = [...looks.filter((item) => !isOnPath(item)), ...looks.filter(isOnPath)];

  return (
    <svg ref={svg} aria-hidden className="pointer-events-none absolute inset-0 hidden h-full w-full @min-[40rem]:block">
      <defs>
        {(['plain', 'before', 'after'] as const).map((head) => (
          <ArrowHead key={head} id={headId(head)} className={HEADS[head]} />
        ))}
      </defs>
      {drawn.map(({ arrow, look }) => (
        <path
          key={arrow.id}
          d={arrow.path}
          fill="none"
          data-look={look}
          strokeWidth={LINES[look].width}
          markerEnd={`url(#${headId(LINES[look].head)})`}
          className={LINES[look].className}
        />
      ))}
    </svg>
  );
}
