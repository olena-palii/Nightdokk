import type { EffortLevel } from './effort';
import { runModels, type RunModelId } from './types';

export interface HelperLimits {
  maxMinutes?: number;
  maxTokens?: number;
}

export interface HelperAgent {
  id: string;
  name: string;
  does: string;
  required?: true;
  added?: true;
  enabled: boolean;
  model: RunModelId;
  effort: EffortLevel;
  fallback: RunModelId | null;
  agent: string;
  limits: HelperLimits;
  skills: string[];
}

export type DesignApprover = 'you' | 'auto' | 'lead';

export type RollbackStarter = 'you' | 'auto' | 'lead';

export interface LeadProfile {
  rollbacks: RollbackStarter;
  approver: DesignApprover;
  name: string;
  model: RunModelId;
  effort: EffortLevel;
  agent: string;
  skills: string[];
  helpers: readonly HelperAgent[];
}

export function anotherCompany(from: RunModelId, to: RunModelId): boolean {
  return runModels[from].provider !== runModels[to].provider;
}

export function copyNameProblem(name: string, profiles: readonly LeadProfile[]): string | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return 'A profile needs a name.';
  return profiles.some((profile) => profile.name.toLowerCase() === wanted) ? 'Another profile has this name.' : null;
}

export function patchByName<Item extends { name: string }>(items: readonly Item[], name: string, patch: NoInfer<Partial<Item>>): Item[] {
  return items.map((item) => (item.name === name ? { ...item, ...patch } : item));
}
