import { currentVersion, textOf, type DesignSection, type DesignText } from './designText';
import type { PlannedTask, Wave } from './planWaves';

export interface DesignPlace {
  version: number;
  line: number;
}

interface PlannedDesign extends Pick<DesignText, 'versions'> {
  waves: readonly Wave[];
}

export interface DesignPoint {
  section: string;
  text: string;
  tickets: readonly string[];
}

export interface MovedPlace extends DesignPlace {
  ticket: string;
  text: string;
  changedIn: number;
}

const COVERED: readonly DesignSection[] = ['Design', 'Guarantees', 'Acceptance criteria'];

interface SectionLine {
  section: string;
  text: string;
}

function sectionLines(text: string): SectionLine[] {
  let section = '';
  return text.split('\n').map((line) => {
    if (line.startsWith('## ')) section = line.slice(3).trim();
    return { section, text: line.trim() };
  });
}

const sameLine = (a: SectionLine) => (b: SectionLine) => a.section === b.section && a.text === b.text;

function sourceLine(design: Pick<DesignText, 'versions'>, { version, line }: DesignPlace): SectionLine {
  return sectionLines(textOf(design, version))[line - 1] ?? { section: '', text: '' };
}

export function lineAt(design: Pick<DesignText, 'versions'>, place: DesignPlace): string {
  return sourceLine(design, place).text;
}

export function changedIn(design: Pick<DesignText, 'versions'>, place: DesignPlace): number | null {
  const source = sourceLine(design, place);
  for (let version = place.version + 1; version <= currentVersion(design); version++) {
    if (!sectionLines(textOf(design, version)).some(sameLine(source))) return version;
  }
  return null;
}

export function placesOf({ source }: PlannedTask): DesignPlace[] {
  return source ? source.lines.map((line) => ({ version: source.version, line })) : [];
}

function pointsOf(text: string): SectionLine[] {
  const points = sectionLines(text).filter((line) => line.text.startsWith('- ') && COVERED.some((name) => name === line.section));
  return points.filter((point, index) => points.findIndex(sameLine(point)) === index);
}

export const withoutBullet = (line: string) => line.replace(/^- /, '');

export function coverageOf(design: PlannedDesign): { points: DesignPoint[]; moved: MovedPlace[] } | null {
  const linked = design.waves.flatMap(({ tasks }) =>
    tasks.flatMap((task) =>
      placesOf(task).map((place) => ({ ...place, ticket: task.ticket, ...sourceLine(design, place), changedIn: changedIn(design, place) })),
    ),
  );
  if (linked.length === 0) return null;
  return {
    points: pointsOf(textOf(design)).map((point) => ({
      ...point,
      tickets: linked.filter((place) => place.changedIn === null && sameLine(point)(place)).map(({ ticket }) => ticket),
    })),
    moved: linked.flatMap((place) => (place.changedIn === null ? [] : [{ ...place, changedIn: place.changedIn }])),
  };
}
