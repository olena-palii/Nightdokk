import { toggledInOrder } from './lists';

export const PROJECT_AREA_NAMES = ['ui', 'backend', 'data', 'infra', 'docs'] as const;
export type ProjectArea = (typeof PROJECT_AREA_NAMES)[number];

export function isProjectArea(value: unknown): value is ProjectArea {
  return (PROJECT_AREA_NAMES as readonly unknown[]).includes(value);
}

export function withAreaToggled(areas: readonly ProjectArea[] | undefined, area: ProjectArea): ProjectArea[] | undefined {
  return toggledInOrder(PROJECT_AREA_NAMES, areas, area);
}
