export interface ChangeDiagramSpec {
  title: string;
  caption?: string;
  code: string;
}

export interface ChangeGroup {
  kind?: 'implementation' | 'refactor' | 'tests' | 'cleanup';
  summary: string;
  description?: string;
  files: readonly string[];
  diagram?: ChangeDiagramSpec;
}

export interface PlanDeviation {
  planned: string;
  actual: string;
  reason: string;
}

export interface PlanOmission {
  item: string;
  reason: string;
}

export interface SkillInvocation {
  version: number;
  name: string;
  minutes: number;
  tokens: number;
  events: number;
  errors: number;
}

export type SkillInvocations = Readonly<Record<string, Readonly<Record<string, readonly SkillInvocation[]>>>>;

export type AgentTelemetry = Readonly<Record<string, Readonly<Record<string, readonly [version: number, events: number, errors: number]>>>>;
