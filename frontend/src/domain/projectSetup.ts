import type { EffortLevel } from './effort';
import type { ModelChoice } from './models';

export interface HelperAgent {
  id: string;
  name: string;
  does: string;
  required?: true;
  added?: true;
  enabled: boolean;
  model: ModelChoice;
  effort: EffortLevel;
  agent: string;
  skills: string[];
}

export type Decider = 'you' | 'auto' | 'agents';

interface AgentSetup {
  effort: EffortLevel;
  skills: readonly string[];
}

export interface ProjectSetup {
  decides: Decider;
  lead: AgentSetup;
  managers: AgentSetup & { maxRuns: number };
  helpers: readonly HelperAgent[];
}

export type ProjectSetups = Readonly<Record<string, ProjectSetup>>;

export function setupIn(setups: ProjectSetups, projectId: string, standard: ProjectSetup): ProjectSetup {
  return (Object.hasOwn(setups, projectId) ? setups[projectId] : undefined) ?? standard;
}

export function withSetup(setups: ProjectSetups, projectId: string, patch: Partial<ProjectSetup>, standard: ProjectSetup): ProjectSetups {
  return { ...setups, [projectId]: { ...setupIn(setups, projectId, standard), ...patch } };
}

export function startedLike(setups: ProjectSetups, projectId: string, fromId: string | null, standard: ProjectSetup): ProjectSetups {
  return { ...setups, [projectId]: fromId === null ? standard : setupIn(setups, fromId, standard) };
}
