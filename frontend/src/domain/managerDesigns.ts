import { isClosed, managerOf, type Design } from './designs';
import type { Manager } from './managers';

const startOf = ({ versions }: Design) => versions[0]?.at ?? '';

export function designsOf(designs: readonly Design[], manager: string): Design[] {
  return designs.filter((design) => managerOf(design) === manager).sort((a, b) => startOf(a).localeCompare(startOf(b)));
}

export function renameManager(designs: readonly Design[], from: string, to: string): Design[] {
  return designs.map((design) =>
    design.managers.some(({ manager }) => manager === from)
      ? { ...design, managers: design.managers.map((lead) => (lead.manager === from ? { ...lead, manager: to } : lead)) }
      : design,
  );
}

export function managersFor({ projectId }: Design, managers: readonly Manager[]): Manager[] {
  return managers.filter((manager) => !manager.archivedOn && manager.projectId === projectId);
}

function handOver(design: Design, manager: string | null, at: string): Design {
  if (managerOf(design) === manager) return design;
  const ended = design.managers.map((lead) => (lead.to === null ? { ...lead, to: at } : lead));
  return { ...design, managers: manager === null ? ended : [...ended, { manager, from: at, to: null }] };
}

export function withManager(design: Design, manager: string | null, at: string): Design {
  return isClosed(design) ? design : handOver(design, manager, at);
}

export function afterArchive(designs: readonly Design[], manager: string, at: string): Design[] {
  return designs.map((design) => (managerOf(design) === manager ? handOver(design, null, at) : design));
}

export function afterRestore(designs: readonly Design[], { name, archivedOn }: Manager, at: string): Design[] {
  return designs.map((design) => {
    const last = design.managers.at(-1);
    return last?.manager === name && last.to !== null && last.to === archivedOn ? handOver(design, name, at) : design;
  });
}

export interface PastDesignLead {
  design: Design;
  manager: string;
  from: string;
  to: string;
}

export function pastDesignLeads(designs: readonly Design[]): PastDesignLead[] {
  return designs
    .flatMap((design) => design.managers.flatMap(({ manager, from, to }) => (to === null ? [] : [{ design, manager, from, to }])))
    .sort((a, b) => b.to.localeCompare(a.to) || b.from.localeCompare(a.from));
}
