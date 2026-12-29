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
  text: string;
  tickets: readonly string[];
}

export interface MovedPlace extends DesignPlace {
  ticket: string;
  text: string;
  changedIn: number;
}

const COVERED: readonly DesignSection[] = ['Design', 'Guarantees', 'Acceptance criteria'];

export function lineAt(design: Pick<DesignText, 'versions'>, { version, line }: DesignPlace): string {
  return textOf(design, version).split('\n')[line - 1]?.trim() ?? '';
}

export function changedIn(design: Pick<DesignText, 'versions'>, place: DesignPlace): number | null {
  const text = lineAt(design, place);
  for (let version = place.version + 1; version <= currentVersion(design); version++) {
    const lines = textOf(design, version).split('\n');
    if (!lines.some((line) => line.trim() === text)) return version;
  }
  return null;
}

export function placesOf({ source }: PlannedTask): DesignPlace[] {
  return source ? source.lines.map((line) => ({ version: source.version, line })) : [];
}

export function pointsOf(text: string): string[] {
  let section: string | null = null;
  const points: string[] = [];
  for (const line of text.split('\n')) {
    if (line.startsWith('## ')) section = line.slice(3).trim();
    else if (line.startsWith('- ') && COVERED.some((name) => name === section)) points.push(line.trim());
  }
  return points;
}

export const withoutBullet = (line: string) => line.replace(/^- /, '');

export function coverageOf(design: PlannedDesign): { points: DesignPoint[]; moved: MovedPlace[] } | null {
  const linked = design.waves.flatMap(({ tasks }) =>
    tasks.flatMap((task) =>
      placesOf(task).map((place) => ({ ...place, ticket: task.ticket, text: lineAt(design, place), changedIn: changedIn(design, place) })),
    ),
  );
  if (linked.length === 0) return null;
  return {
    points: pointsOf(textOf(design)).map((text) => ({
      text,
      tickets: linked.filter((place) => place.changedIn === null && place.text === text).map(({ ticket }) => ticket),
    })),
    moved: linked.flatMap((place) => (place.changedIn === null ? [] : [{ ...place, changedIn: place.changedIn }])),
  };
}
