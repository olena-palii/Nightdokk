import type { EffortLevel } from './effort';
import type { RunModelId } from './types';

export type ModelChoice = RunModelId | 'default';

export const MODEL_BLOCKS = ['runs', 'managers', 'lead'] as const;
export type ModelBlock = (typeof MODEL_BLOCKS)[number];

export interface BlockModels {
  all: readonly RunModelId[];
  projects: Readonly<Record<string, readonly RunModelId[]>>;
}

export interface ReplacementRow {
  id: string;
  models: readonly RunModelId[];
}

export interface ModelSettings {
  blocks: Readonly<Record<ModelBlock, BlockModels>>;
  replacements: readonly ReplacementRow[];
}

export function listFor({ blocks }: ModelSettings, block: ModelBlock, projectId?: string): readonly RunModelId[] {
  const { all, projects } = blocks[block];
  return (projectId !== undefined && Object.hasOwn(projects, projectId) ? projects[projectId] : undefined) ?? all;
}

export function defaultModel(settings: ModelSettings, block: ModelBlock, projectId?: string): RunModelId {
  const [first] = listFor(settings, block, projectId);
  if (!first) throw new Error(`The block ${block} has no default model`);
  return first;
}

export function resolveModel(choice: ModelChoice, settings: ModelSettings, block: ModelBlock, projectId?: string): RunModelId {
  return choice === 'default' ? defaultModel(settings, block, projectId) : choice;
}

export function fallbackModels(choice: ModelChoice, settings: ModelSettings, block: ModelBlock, projectId?: string): RunModelId[] {
  const wanted = resolveModel(choice, settings, block, projectId);
  const row = choice === 'default' ? undefined : settings.replacements.find(({ models }) => models.includes(wanted));
  const ordered = [...(row?.models ?? []), ...listFor(settings, block, projectId)];
  return [...new Set(ordered)].filter((model) => model !== wanted);
}

export function nearestEffort(effort: EffortLevel, supported: readonly EffortLevel[]): EffortLevel {
  const order: readonly EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max'];
  const distance = (level: EffortLevel) => Math.abs(order.indexOf(level) - order.indexOf(effort));
  return supported.reduce((best, level) => (distance(level) < distance(best) ? level : best));
}

const MINUTES = { d: 1440, h: 60, m: 1 } as const;

export function minutesUntil(text: string): number | undefined {
  const parts = [...text.matchAll(/(\d+)\s*([dhm])\b/g)];
  if (parts.length === 0) return undefined;
  return parts.reduce((sum, [, amount, unit]) => sum + Number(amount) * MINUTES[unit as keyof typeof MINUTES], 0);
}

export function movedItem<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  if (from < 0 || from >= next.length) return next;
  next.splice(Math.max(0, Math.min(to, items.length - 1)), 0, ...next.splice(from, 1));
  return next;
}

export function withBlockList(
  settings: ModelSettings,
  block: ModelBlock,
  projectId: string | null,
  models: readonly RunModelId[],
): ModelSettings {
  if (models.length === 0) return settings;
  const current = settings.blocks[block];
  const next = projectId === null ? { ...current, all: models } : { ...current, projects: { ...current.projects, [projectId]: models } };
  return { ...settings, blocks: { ...settings.blocks, [block]: next } };
}

export function withoutProject(settings: ModelSettings, block: ModelBlock, projectId: string): ModelSettings {
  const current = settings.blocks[block];
  const projects = Object.fromEntries(Object.entries(current.projects).filter(([id]) => id !== projectId));
  return { ...settings, blocks: { ...settings.blocks, [block]: { ...current, projects } } };
}
