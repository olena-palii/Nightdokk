import { partNames, type ChangeKind, type MissingCommit } from './updates';

export type RollbackWarning =
  { kind: 'none' } | { kind: 'hidden'; what: string } | { kind: 'step'; step: string } | { kind: 'impossible'; why: string };

export interface VersionRollback {
  installedAt: string;
  changes: readonly MissingCommit[];
  brings: readonly ChangeKind[];
  warning: RollbackWarning;
}

export function repairedSince(count: number, rollbacks: readonly { id: string; target: string }[]): boolean {
  const targets = new Map(rollbacks.map(({ id, target }) => [id, target]));
  const undone = new Set(targets.values());
  return rollbacks.slice(count).some(({ id, target }) => {
    let change = target;
    let takesOut = true;
    for (let earlier = targets.get(change); earlier !== undefined; earlier = targets.get(change)) {
      change = earlier;
      takesOut = !takesOut;
    }
    return takesOut && !undone.has(id);
  });
}

export function goingAway(count: number): string {
  return count === 1 ? 'This change goes away' : `These ${String(count)} changes go away`;
}

export function changingBack(brings: readonly ChangeKind[]): string {
  const parts = partNames(brings.filter((kind) => kind !== 'migration'));
  const last = parts.pop();
  const agents = 'Agents that work go on.';
  if (last === undefined) return agents;
  if (parts.length === 0) return `Only ${last} ${last.endsWith('s') ? 'change' : 'changes'} back. ${agents}`;
  const all = `${parts.join(', ')} and ${last} change back.`;
  return `${all.charAt(0).toUpperCase()}${all.slice(1)} ${agents}`;
}

export function rollbackWarning(warning: RollbackWarning): string | null {
  switch (warning.kind) {
    case 'hidden':
      return `The update added something to the database. ${warning.what} hidden until you update again.`;
    case 'step':
      return `At the computer: ${warning.step}`;
    case 'impossible':
      return `This update cannot be taken back: ${warning.why}.`;
    case 'none':
      return null;
  }
}

export function warningBeforeUpdate(warning: RollbackWarning): string | null {
  if (warning.kind === 'step') return `A rollback of this update needs a step at the computer: ${warning.step}`;
  if (warning.kind === 'impossible') return `This update cannot be taken back: ${warning.why}.`;
  return null;
}
