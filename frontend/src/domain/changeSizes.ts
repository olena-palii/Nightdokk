import { toggledInOrder } from './lists';

export const CHANGE_SIZE_NAMES = ['xs', 's', 'm', 'l', 'xl'] as const;
export type ChangeSize = (typeof CHANGE_SIZE_NAMES)[number];

export function isChangeSize(value: unknown): value is ChangeSize {
  return (CHANGE_SIZE_NAMES as readonly unknown[]).includes(value);
}

export function withSizeToggled(sizes: readonly ChangeSize[] | undefined, size: ChangeSize): ChangeSize[] | undefined {
  return toggledInOrder(CHANGE_SIZE_NAMES, sizes, size);
}
