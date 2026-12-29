import type { StageId } from '@/domain/types';

export type ScopeOption = { value: string; label: string; description: string } & (
  { kind: 'stage'; stageId: StageId } | { kind: 'manager' | 'session' | 'general' }
);

export const SCOPE_OPTIONS: readonly ScopeOption[] = [
  {
    value: 'stage:reproduce',
    label: 'Stage · Reproduce',
    kind: 'stage',
    stageId: 'reproduce',
    description: 'Active while reproducing a bug',
  },
  {
    value: 'stage:implement',
    label: 'Stage · Implement',
    kind: 'stage',
    stageId: 'implement',
    description: 'Active during implementation steps',
  },
  {
    value: 'stage:refactor',
    label: 'Stage · Refactor',
    kind: 'stage',
    stageId: 'refactor',
    description: 'Active during cleanup & refactoring',
  },
  {
    value: 'stage:verify',
    label: 'Stage · Verify',
    kind: 'stage',
    stageId: 'verify',
    description: 'Active during independent verification',
  },
  { value: 'stage:ci', label: 'Stage · CI', kind: 'stage', stageId: 'ci', description: 'Active during CI checks' },
  {
    value: 'stage:review',
    label: 'Stage · Review',
    kind: 'stage',
    stageId: 'review',
    description: 'Active during final review & UI checks',
  },
  { value: 'manager:every', label: 'Manager', kind: 'manager', description: 'Used by managers in all their work' },
  { value: 'manager:inbox', label: 'Manager · Inbox', kind: 'manager', description: 'Specialized session for Inbox triage' },
  { value: 'manager:boards', label: 'Manager · Boards', kind: 'manager', description: 'Specialized session for Boards & planning' },
  { value: 'session', label: 'Session', kind: 'session', description: 'Standalone session jobs outside orchestrators' },
  { value: 'general', label: 'General · Project-wide', kind: 'general', description: 'Available in any stage, manager, or chat' },
];

export function sortScopesInOrder(scopes: readonly string[]): string[] {
  const rank = (value: string) => {
    const idx = SCOPE_OPTIONS.findIndex((item) => item.value === value);
    return idx === -1 ? SCOPE_OPTIONS.length : idx;
  };
  return [...scopes].sort((a, b) => rank(a) - rank(b));
}

export function scopeOptionFor(value: string): ScopeOption {
  const option = SCOPE_OPTIONS.find((item) => item.value === value);
  if (!option) throw new Error(`Unknown scope ${value}`);
  return option;
}
