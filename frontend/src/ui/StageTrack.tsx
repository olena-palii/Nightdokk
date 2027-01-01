import type { StageBoxState } from './stageStates';

export const STAGE_BOX_LABELS: Record<StageBoxState, string> = {
  not_started: 'not started',
  working: 'working',
  needs_you: 'needs you',
  review_ready: 'ready for review',
  waiting: 'resumes by itself',
  paused: 'paused by you',
  failed: 'failed',
  done: 'done',
  skipped: 'skipped',
  cancelled: 'cancelled',
};

export interface StageTrackItem {
  id: string;
  label: string;
  shortLabel: string;
  state: StageBoxState;
  problem?: { label: string; tone: 'danger' | 'attention' };
  note?: string;
  attempt: number;
  returns?: number;
}

export function stageTone(item: StageTrackItem) {
  return item.problem?.tone === 'danger' ? 'failed' : item.state;
}

export function stageDescription(item: StageTrackItem): string {
  return item.note ?? `${item.label}: ${item.problem?.label ?? STAGE_BOX_LABELS[item.state]}`;
}

export function describeStage(item: StageTrackItem): string {
  const attempt = item.attempt > 1 ? `, attempt ${String(item.attempt)}` : '';
  const returns = item.returns ? `, sent the work back ${item.returns === 1 ? 'once' : `${String(item.returns)} times`}` : '';
  return `${stageDescription(item)}${attempt}${returns}`;
}
