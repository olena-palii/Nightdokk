import { readFocusMetric } from '@/domain/experiment';
import type { CoreFocusMetric, ExperimentCategory, ExperimentStatus, FocusMetric } from '@/domain/types';
import type { StatusTone } from '@/ui';

export const MAX_FOCUS_METRICS = 4;

export const DEFAULT_FOCUS_METRICS: readonly FocusMetric[] = ['avg_tokens', 'avg_rounds', 'avg_duration'];

const CORE_FOCUS_LABELS: Record<CoreFocusMetric, string> = {
  avg_tokens: 'Avg tokens',
  avg_rounds: 'Avg rounds',
  avg_duration: 'Avg duration',
  completion_rate: 'Completion',
  review_rejections: 'Review rejected',
  events: 'Avg events',
  errors: 'Avg errors',
  issues_all: 'Targeted issues',
};

export function focusMetricLabel(metric: FocusMetric): string {
  const read = readFocusMetric(metric);
  return read.kind === 'issue' ? `Issues: ${read.tag}` : CORE_FOCUS_LABELS[read.metric];
}

export const EXPERIMENT_STATUSES: readonly {
  id: ExperimentStatus;
  label: string;
  tone: StatusTone;
}[] = [
  { id: 'active', label: 'Active', tone: 'run' },
  { id: 'scheduled', label: 'Scheduled', tone: 'quiet' },
  { id: 'success', label: 'Success', tone: 'done' },
  { id: 'failed', label: 'Failed', tone: 'danger' },
  { id: 'canceled', label: 'Canceled', tone: 'quiet' },
];

export const EXPERIMENT_CATEGORIES: readonly { id: ExperimentCategory; label: string }[] = [
  { id: 'skill', label: 'Skill' },
  { id: 'agent', label: 'Agent' },
  { id: 'workflow', label: 'Workflow' },
  { id: 'ci-tooling', label: 'CI / Tooling' },
  { id: 'model', label: 'Model' },
  { id: 'rules', label: 'Rules' },
];

export function categoryLabel(category: ExperimentCategory): string {
  const found = EXPERIMENT_CATEGORIES.find((item) => item.id === category);
  if (!found) throw new Error(`Unknown experiment category ${category}`);
  return found.label;
}

export function hasExperimentEndDate(status: ExperimentStatus): boolean {
  return status === 'success' || status === 'failed' || status === 'canceled';
}
