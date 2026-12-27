import { toggledInOrder } from './lists';

export const CHANGE_SIZE_NAMES = ['xs', 's', 'm', 'l', 'xl'] as const;
export type ChangeSize = (typeof CHANGE_SIZE_NAMES)[number];

export function changeSizeOf(lines: number): ChangeSize {
  if (lines < 10) return 'xs';
  if (lines < 100) return 's';
  if (lines < 300) return 'm';
  return lines < 700 ? 'l' : 'xl';
}

export function isChangeSize(value: unknown): value is ChangeSize {
  return (CHANGE_SIZE_NAMES as readonly unknown[]).includes(value);
}

export function withSizeToggled(sizes: readonly ChangeSize[] | undefined, size: ChangeSize): ChangeSize[] | undefined {
  return toggledInOrder(CHANGE_SIZE_NAMES, sizes, size);
}
