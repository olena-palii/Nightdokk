import { currentVersion, textOf, type DesignText } from './designText';

interface DesignPlace {
  version: number;
  line: number;
}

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

export const withoutBullet = (line: string) => line.replace(/^- /, '');
