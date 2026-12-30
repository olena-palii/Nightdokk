type Attributes = Readonly<Record<string, string | number>>;
export type IconPart = readonly [tag: string, attributes: Attributes];
type Point = readonly [x: number, y: number];
interface Step {
  kind: string;
  values: readonly number[];
  from: Point;
  end: Point;
}
interface Stroke {
  text: string;
  length: number;
  reach: number;
}

const VALUES: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const COMMAND = /([achlmqstvz])([^achlmqstvz]*)/gi;
const NUMBER = /^[\s,]*([-+]?(?:\d+\.?\d*|\.\d+))/;
const FLAG = /^[\s,]*([01])/;
const LARGEST_CORNER = 2.6;
const LARGEST_BEND = 5;
const SHARPEST_TURN = 2.5;
const SMALLEST_TURN = 0.15;
const CENTER = 12;
const LIVE_HALF = 10;
const DOT_LENGTH = 0.5;
const SAME_PLACE = 0.002;
const HALF_CIRCLE_GAP = 0.001;
const QUARTER_HANDLE = 0.552;

const toThousandths = (value: number) => Number(value.toFixed(3));
const distance = ([x1, y1]: Point, [x2, y2]: Point) => Math.hypot(x2 - x1, y2 - y1);

function readValues(kind: string, text: string): number[] {
  const values: number[] = [];
  let rest = text;
  for (;;) {
    const isFlag = kind === 'A' && [3, 4].includes(values.length % 7);
    const match = (isFlag ? FLAG : NUMBER).exec(rest);
    if (!match) return values;
    values.push(Number(match[1]));
    rest = rest.slice(match[0].length);
  }
}

function readCommands(path: string): { letter: string; values: number[] }[] {
  return [...path.matchAll(COMMAND)].flatMap(([, letter = '', text = '']) => {
    const size = VALUES[letter.toUpperCase()] ?? 0;
    if (size === 0) return [{ letter, values: [] }];
    const values = readValues(letter.toUpperCase(), text);
    const repeated = { m: 'l', M: 'L' }[letter] ?? letter;
    return Array.from({ length: values.length / size }, (_, index) => ({
      letter: index === 0 ? letter : repeated,
      values: values.slice(index * size, (index + 1) * size),
    }));
  });
}

function absolute(kind: string, values: readonly number[], from: Point, base: Point): Pick<Step, 'kind' | 'values'> {
  const [first = 0] = values;
  if (kind === 'H') return { kind: 'L', values: [base[0] + first, from[1]] };
  if (kind === 'V') return { kind: 'L', values: [from[0], base[1] + first] };
  const shape = kind === 'A' ? 5 : 0;
  return { kind, values: values.map((value, index) => (index < shape ? value : value + (base[(index - shape) % 2] ?? 0))) };
}

function readSteps(path: string): Step[] {
  const steps: Step[] = [];
  let from: Point = [0, 0];
  let start: Point = [0, 0];
  for (const { letter, values } of readCommands(path)) {
    const kind = letter.toUpperCase();
    if (kind === 'Z') {
      steps.push({ kind, values: [], from, end: start });
      from = start;
      continue;
    }
    if (kind !== 'M' && steps.at(-1)?.kind === 'Z') steps.push({ kind: 'M', values: start, from, end: start });
    const step = absolute(kind, values, from, letter === kind ? [0, 0] : from);
    const [x = 0, y = 0] = step.values.slice(-2);
    const end: Point = [x, y];
    steps.push({ ...step, from, end });
    if (kind === 'M') start = end;
    from = end;
  }
  return steps;
}

const isNear = (value: number, wanted: number) => Math.abs(value - wanted) <= wanted / 10;

function withArc(step: Step): Step {
  if (step.kind !== 'C') return step;
  const { values, from, end } = step;
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = values;
  const radius = distance(from, end) / Math.SQRT2;
  const handle = radius * QUARTER_HANDLE;
  const [width1, height1, width2, height2] = [x1 - from[0], y1 - from[1], end[0] - x2, end[1] - y2];
  const isQuarter =
    isNear(Math.hypot(width1, height1), handle) &&
    isNear(Math.hypot(width2, height2), handle) &&
    Math.abs(width1 * width2 + height1 * height2) <= handle ** 2 / 10;
  if (!isQuarter) return step;
  return { ...step, kind: 'A', values: [radius, radius, 0, 0, Number(width1 * height2 > height1 * width2), ...end] };
}

function turnOf({ kind, values: [radiusX = 0, radiusY = 0, , large = 0], from, end }: Step): number {
  if (kind !== 'A' || radiusX !== radiusY) return 0;
  if (large === 1 && distance(from, end) / 2 < radiusX - HALF_CIRCLE_GAP) return 0;
  return 2 * Math.asin(Math.min(1, distance(from, end) / 2 / radiusX));
}

function cornersOf(step: Step): Point[] {
  const { values, from, end } = step;
  const [radius = 0, , , , sweep] = values;
  const turn = turnOf(step);
  if (turn < SMALLEST_TURN) return [];
  const side = sweep === 1 ? -1 : 1;
  const chord = Math.atan2(end[1] - from[1], end[0] - from[0]);
  const reachFrom = ([x, y]: Point, direction: number, length: number): Point => [
    x + length * Math.cos(direction),
    y + length * Math.sin(direction),
  ];
  if (turn <= SHARPEST_TURN) return [reachFrom(from, chord + (side * turn) / 2, distance(from, end) / 2 / Math.cos(turn / 2))];
  const depth = Math.max(radius, distance(from, end) / 2) * (1 - Math.cos(turn / 2));
  return [from, end].map((point) => reachFrom(point, chord + (side * Math.PI) / 2, depth));
}

const isLine = (step: Step | undefined) => step !== undefined && 'LZ'.includes(step.kind);

function largestRadius(steps: readonly Step[], index: number, isClosed: boolean): number {
  const sides = steps.filter(({ kind, from, end }) => kind !== 'Z' || distance(from, end) > SAME_PLACE);
  const before = isClosed ? sides.at(index - 1) : sides[index - 1];
  const after = sides[isClosed ? (index + 1) % sides.length : index + 1];
  const step = steps[index];
  const isLooseHalfCircle = (!before || !after) && step !== undefined && turnOf(step) > SHARPEST_TURN;
  if (isLooseHalfCircle) return 0;
  return isLine(before) && isLine(after) ? LARGEST_BEND : LARGEST_CORNER;
}

const textOf = (kind: string, values: readonly number[]) => kind + values.map(toThousandths).join(' ');

function sharpenStroke([start, ...steps]: readonly Step[]): Stroke {
  const isRound = steps.every(({ kind }) => kind !== 'L');
  const length = steps.reduce((sum, { from, end }) => sum + distance(from, end), 0);
  const last = steps.at(-1);
  const isClosed = start !== undefined && last !== undefined && length > DOT_LENGTH && distance(start.end, last.end) <= SAME_PLACE;
  const bends = steps.map(withArc);
  const corners = bends.map((step, index) => {
    const [radius = 0] = step.values;
    return !isRound && radius <= largestRadius(bends, index, isClosed) ? cornersOf(step) : [];
  });
  const lines = steps.map((step, index) => {
    const [first, ...others] = corners[index] ?? [];
    return first ? [first, ...others, step.end].map((point) => textOf('L', point)).join('') : textOf(step.kind, step.values);
  });
  return {
    text: textOf('M', start?.values ?? []) + lines.join('') + (isClosed && last.kind !== 'Z' ? 'Z' : ''),
    length,
    reach: Math.max(0, ...corners.flat(2).map((place) => Math.abs(place - CENTER))),
  };
}

function sharpenPath(path: string): Stroke[] {
  const strokes: Step[][] = [];
  for (const step of readSteps(path)) {
    if (step.kind === 'M') strokes.push([step]);
    else strokes.at(-1)?.push(step);
  }
  return strokes.map(sharpenStroke);
}

const isDot = ({ length }: Stroke) => length > 0 && length <= DOT_LENGTH;

const isDotLine = ({ x1, y1, x2, y2 }: Attributes) => distance([Number(x1), Number(y1)], [Number(x2), Number(y2)]) <= DOT_LENGTH;

const withoutRadius = (attributes: Attributes): Attributes =>
  Object.fromEntries(Object.entries(attributes).filter(([name]) => name !== 'rx' && name !== 'ry'));

function sharpenPart([tag, attributes]: IconPart): { parts: IconPart[]; reach: number } {
  if (tag === 'rect') return { parts: [[tag, withoutRadius(attributes)]], reach: 0 };
  if (tag === 'line' && isDotLine(attributes)) return { parts: [[tag, { ...attributes, className: 'icon-dot' }]], reach: 0 };
  if (tag !== 'path') return { parts: [[tag, attributes]], reach: 0 };
  const strokes = sharpenPath(String(attributes.d));
  const lines = strokes.filter((stroke) => !isDot(stroke));
  const dots = strokes.filter(isDot);
  const parts: IconPart[] = [];
  if (lines.length > 0) parts.push([tag, { ...attributes, d: lines.map(({ text }) => text).join('') }]);
  if (dots.length > 0) {
    parts.push([
      tag,
      { ...attributes, key: `${String(attributes.key)}-dot`, className: 'icon-dot', d: dots.map(({ text }) => text).join('') },
    ]);
  }
  return { parts, reach: Math.max(0, ...strokes.map(({ reach }) => reach)) };
}

export function sharpenIcon(parts: readonly IconPart[]): { parts: IconPart[]; transform?: string } {
  const sharp = parts.map(sharpenPart);
  const reach = Math.max(...sharp.map((part) => part.reach));
  const result = { parts: sharp.flatMap((part) => part.parts) };
  if (reach <= LIVE_HALF) return result;
  const scale = LIVE_HALF / reach;
  const shift = String(toThousandths(CENTER * (1 - scale)));
  return { ...result, transform: `translate(${shift} ${shift}) scale(${String(toThousandths(scale))})` };
}
