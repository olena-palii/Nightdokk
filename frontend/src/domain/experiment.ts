import { TODAY } from './today';

export type ExperimentStatus = 'active' | 'scheduled' | 'success' | 'failed' | 'canceled';

export type ExperimentCategory = 'skill' | 'agent' | 'workflow' | 'ci-tooling' | 'model' | 'rules';

export const coreFocusMetrics = [
  'avg_tokens',
  'avg_rounds',
  'avg_duration',
  'completion_rate',
  'review_rejections',
  'events',
  'errors',
  'issues_all',
] as const;

export type CoreFocusMetric = (typeof coreFocusMetrics)[number];
export type FocusMetric = CoreFocusMetric | `issue:${string}`;

const ISSUE_METRIC = 'issue:';

export function readFocusMetric(metric: FocusMetric): { kind: 'core'; metric: CoreFocusMetric } | { kind: 'issue'; tag: string } {
  const core = coreFocusMetrics.find((item) => item === metric);
  if (core) return { kind: 'core', metric: core };
  return { kind: 'issue', tag: metric.slice(ISSUE_METRIC.length) };
}

export interface ExperimentRecord {
  id: string;
  title: string;
  category: ExperimentCategory;
  status: ExperimentStatus;
  startAt: string;
  endAt?: string;
  projectIds: string[];
  agentTags: string[];
  issueTags: string[];
  focusMetrics?: readonly FocusMetric[];
  notes?: string;
}

export function experimentStartingToday(
  fields: Omit<ExperimentRecord, 'id' | 'status' | 'startAt' | 'endAt'>,
): Omit<ExperimentRecord, 'id'> {
  return { ...fields, status: 'active', startAt: `${TODAY}T09:00` };
}
