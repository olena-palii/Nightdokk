import type { Design } from './designs';

const startOf = ({ versions }: Design) => versions[0]?.at ?? '';

export function designsOf(designs: readonly Design[], manager: string): Design[] {
  return designs.filter((design) => design.manager === manager).sort((a, b) => startOf(a).localeCompare(startOf(b)));
}

export function renameManager(designs: readonly Design[], from: string, to: string): Design[] {
  return designs.map((design) => (design.manager === from ? { ...design, manager: to } : design));
}
