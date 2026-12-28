import type { CSSProperties } from 'react';
import { SOFT_DRAWINGS } from './softShapes';

interface Drawing {
  tone?: string;
  line: string;
  solid?: string;
}

const GEAR =
  'M15.82 8.55L17.96 8.6L17.96 11.4L15.82 11.45L15.14 13.09L16.62 14.64L14.64 16.62L13.09 15.14L11.45 15.82L11.4 17.96L8.6 17.96L8.55 15.82L6.91 15.14L5.36 16.62L3.38 14.64L4.86 13.09L4.18 11.45L2.04 11.4L2.04 8.6L4.18 8.55L4.86 6.91L3.38 5.36L5.36 3.38L6.91 4.86L8.55 4.18L8.6 2.04L11.4 2.04L11.45 4.18L13.09 4.86L14.64 3.38L16.62 5.36L15.14 6.91z';
const EYE = 'M1.5 10C3.8 6.3 6.7 4.5 10 4.5s6.2 1.8 8.5 5.5c-2.3 3.7-5.2 5.5-8.5 5.5S3.8 13.7 1.5 10z';
const PERSON = 'M10 2.75a3 3 0 1 0 .01 0zM3.25 17.25c0-3.9 2.9-6 6.75-6s6.75 2.1 6.75 6z';
const BUG = 'M10 6.25a4.25 4.25 0 0 1 4.25 4.25v2.25a4.25 4.5 0 0 1-8.5 0V10.5A4.25 4.25 0 0 1 10 6.25z';

const DRAWINGS = {
  knowledge: {
    tone: 'M10 5.5c1.5-1.25 4.25-1.75 7.25-1.75v11.5c-3 0-5.75.5-7.25 1.75z',
    line: 'M10 5.5C8.5 4.25 5.75 3.75 2.75 3.75v11.5c3 0 5.75.5 7.25 1.75 1.5-1.25 4.25-1.75 7.25-1.75V3.75c-3 0-5.75.5-7.25 1.75zM10 5.5V17',
  },
  designs: {
    tone: 'M3.75 2.75h9v14.5h-9z',
    line: 'M12.75 6V2.75h-9v14.5h9V14M6.25 6.25h4M6.25 9.5h2.5M9.5 14l.75-2.75 6-6 2 2-6 6z',
  },
  inbox: { tone: 'M2.75 4.75h14.5L10 11z', line: 'M2.75 4.75h14.5v10.5H2.75zM2.75 5 10 11l7.25-6' },
  agents: {
    tone: 'M3.75 6.75h12.5v9.5H3.75z',
    line: 'M3.75 6.75h12.5v9.5H3.75zM10 6.75V3.5M1.25 9.5v4M18.75 9.5v4',
    solid: 'M7 10h2v3H7zM11 10h2v3h-2zM8.5 1.5h3V4h-3z',
  },
  sessions: {
    tone: 'M2.75 3.75h14.5v3.5H2.75z',
    line: 'M2.75 3.75h14.5v12.5H2.75zM2.75 7.25h14.5M5.75 9.75 8 11.75l-2.25 2M10.25 13.75h4',
  },
  stages: {
    tone: 'M7.75 3.75h4.5v12.5h-4.5z',
    line: 'M1.75 7.25h3.5v5.5h-3.5zM7.75 3.75h4.5v12.5h-4.5zM14.75 7.25h3.5v5.5h-3.5zM5.25 10h2.5M12.25 10h2.5',
  },
  library: {
    tone: 'M2.75 11.75h5.5v5.5h-5.5z',
    line: 'M2.75 2.75h5.5v5.5h-5.5zM2.75 11.75h5.5v5.5h-5.5zM11.75 11.75h5.5v5.5h-5.5z',
    solid: 'M14.5 1l1.3 3.2L19 5.5l-3.2 1.3L14.5 10l-1.3-3.2L10 5.5l3.2-1.3z',
  },
  boards: { tone: 'M7.75 3.75h4.5v7.5h-4.5z', line: 'M1.75 3.75h4v12.5h-4zM7.75 3.75h4.5v7.5h-4.5zM14.25 3.75h4v10h-4z' },
  projects: { tone: 'M2.75 9.25h14.5v7H2.75z', line: 'M2.75 3.75h5l2 2.5h7.5v10H2.75zM2.75 9.25h14.5' },
  statistics: {
    tone: 'M13.75 2.75h3.5v14.5h-3.5z',
    line: 'M2.75 11.75h3.5v5.5h-3.5zM8.25 7.75h3.5v9.5h-3.5zM13.75 2.75h3.5v14.5h-3.5z',
  },
  'blind-tests': {
    tone: 'M10 3.75h7.25v12.5H10z',
    line: 'M2.75 3.75h14.5v12.5H2.75zM10 3.75v12.5M10 9.25l5.5-5.5M10 14.75l7.25-7.25M13.5 16.25l3.75-3.75',
  },
  issues: {
    tone: BUG,
    line: `${BUG}M10 10v7M5.75 9.5 2.5 7.5M14.25 9.5l3.25-2M5.75 12.75H1.75M14.25 12.75h4M6.5 15.25 3.25 17.5M13.5 15.25l3.25 2.25M7.25 6.75a2.75 3 0 0 1 5.5 0M7.75 4.25 6.25 2.25M12.25 4.25l1.5-2`,
  },
  prevention: {
    tone: 'M10 2.25l6.75 2.5V9.5c0 4-2.75 6.75-6.75 8.25z',
    line: 'M10 2.25l6.75 2.5V9.5c0 4-2.75 6.75-6.75 8.25-4-1.5-6.75-4.25-6.75-8.25V4.75zM6.75 9.75l2.35 2.35 4.4-4.4',
  },
  experiments: {
    tone: 'M5.7 11.75h8.6l2.45 4.5H3.25z',
    line: 'M7.75 2.75v5l-4.5 8.5h13.5l-4.5-8.5v-5M6 2.75h8M5.7 11.75h8.6',
  },
  settings: { tone: GEAR, line: `${GEAR}M10 7.4a2.6 2.6 0 1 0 .01 0z` },
  sun: {
    tone: 'M10 6a4 4 0 1 0 .01 0z',
    line: 'M10 6a4 4 0 1 0 .01 0zM10 1v2.75M10 16.25V19M1 10h2.75M16.25 10H19M3.65 3.65l1.9 1.9M14.45 14.45l1.9 1.9M3.65 16.35l1.9-1.9M14.45 5.55l1.9-1.9',
  },
  moon: { tone: 'M8 3a7.25 7.25 0 1 0 9 9A6.5 6.5 0 0 1 8 3z', line: 'M8 3a7.25 7.25 0 1 0 9 9A6.5 6.5 0 0 1 8 3z' },
  map: {
    tone: 'M7.5 3.25l5 2v11.5l-5-2z',
    line: 'M2.75 5.25l4.75-2 5 2 4.75-2v11.5l-4.75 2-5-2-4.75 2zM7.5 3.25v11.5M12.5 5.25v11.5',
  },
  capture: { tone: 'M2.75 13.25h14.5v3.5H2.75z', line: 'M10 2.5v8M6.25 7 10 10.75 13.75 7M2.75 11v5.75h14.5V11' },
  'needs-you': {
    tone: 'M4.75 14.25V8.5a5.25 5.25 0 0 1 10.5 0v5.75z',
    line: 'M4.75 14.25V8.5a5.25 5.25 0 0 1 10.5 0v5.75M2.75 14.25h14.5M8 17.25h4',
  },
  running: { tone: 'M5.75 3.5 16 10 5.75 16.5z', line: 'M5.75 3.5 16 10 5.75 16.5z' },
  runs: { tone: 'M2.75 3.75h14.5v3.5H2.75z', line: 'M2.75 3.75h14.5v3.5H2.75zM2.75 11h14.5M2.75 15.25h14.5' },
  finished: { tone: 'M2.75 2.75h14.5v14.5H2.75z', line: 'M2.75 2.75h14.5v14.5H2.75zM6 10.25l2.75 2.75L14 7.5' },
  newest: { tone: 'M10 2.25a7.75 7.75 0 1 0 .01 0z', line: 'M10 2.25a7.75 7.75 0 1 0 .01 0zM10 5.75V10h4' },
  work: { line: 'M6.25 5.25 1.75 10l4.5 4.75M13.75 5.25 18.25 10l-4.5 4.75M11.75 3.25l-3.5 13.5' },
  checks: { line: 'M2 5.75l2 2 3.5-4M2 13.75l2 2 3.5-4M10.25 6H18M10.25 14H18' },
  agent_review: { tone: EYE, line: EYE, solid: 'M10 7.25a2.75 2.75 0 1 0 .01 0z' },
  review: { tone: PERSON, line: PERSON },
} as const satisfies Record<string, Drawing>;

export type GlyphName = keyof typeof DRAWINGS;

export function isGlyphName(name: string): name is GlyphName {
  return name in DRAWINGS;
}

interface GlyphScale extends CSSProperties {
  '--glyph-scale': number;
}

function Strokes({ drawing: { tone, line, solid }, className }: { drawing: Drawing; className: string }) {
  return (
    <g className={className}>
      {tone && <path className="glyph-tone" fill="currentColor" d={tone} />}
      <path fill="none" stroke="currentColor" className="glyph-line" d={line} />
      {solid && <path fill="currentColor" d={solid} />}
    </g>
  );
}

export function Glyph({ name, size, page }: { name: GlyphName; size: number; page?: string }) {
  const style: GlyphScale = { '--glyph-scale': 20 / size };
  return (
    <svg
      style={style}
      className={page ? 'page-icon' : 'glyph'}
      data-page={page}
      width={size}
      height={size}
      viewBox="0 0 20 20"
      aria-hidden="true">
      <Strokes drawing={DRAWINGS[name]} className="shape-sharp" />
      <Strokes drawing={SOFT_DRAWINGS[name]} className="shape-soft" />
    </svg>
  );
}
