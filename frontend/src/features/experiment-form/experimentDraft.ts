import { TODAY } from '@/domain/today';
import type { ExperimentCategory, ExperimentRecord, ExperimentStatus, FocusMetric } from '@/domain/types';
import { DEFAULT_FOCUS_METRICS, hasExperimentEndDate } from '@/features/experiment-options/experimentStatus';

export interface ExperimentDraft {
  id: string | null;
  title: string;
  category: ExperimentCategory;
  status: ExperimentStatus;
  startAt: string;
  endAt: string;
  projectIds: string[];
  agentTagsRaw: string;
  issueTagsRaw: string;
  focusMetrics: FocusMetric[];
  notes: string;
}

export type ExperimentInput = Omit<ExperimentRecord, 'id'>;

export type DateProblems = Partial<Record<'startAt' | 'endAt', string>>;

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DATE_PROBLEM = 'Enter a real date and time as YYYY-MM-DD HH:MM';

function isRealDateTime(value: string): boolean {
  if (!DATE_TIME.test(value)) return false;
  const time = Date.parse(`${value}Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}

export function draftDateProblems(draft: ExperimentDraft): DateProblems {
  return {
    startAt: isRealDateTime(draft.startAt) ? undefined : DATE_PROBLEM,
    endAt: !hasExperimentEndDate(draft.status) || isRealDateTime(draft.endAt) ? undefined : DATE_PROBLEM,
  };
}

export function newExperimentDraft(status: ExperimentStatus, projectIds: readonly string[]): ExperimentDraft {
  return {
    id: null,
    title: '',
    category: 'workflow',
    status,
    startAt: `${TODAY}T11:00`,
    endAt: '',
    projectIds: [...projectIds],
    agentTagsRaw: '',
    issueTagsRaw: '',
    focusMetrics: [...DEFAULT_FOCUS_METRICS],
    notes: '',
  };
}

export function experimentDraft(exp: ExperimentRecord): ExperimentDraft {
  return {
    id: exp.id,
    title: exp.title,
    category: exp.category,
    status: exp.status,
    startAt: exp.startAt,
    endAt: exp.endAt ?? '',
    projectIds: [...exp.projectIds],
    agentTagsRaw: exp.agentTags.join(', '),
    issueTagsRaw: exp.issueTags.join(', '),
    focusMetrics: exp.focusMetrics?.length ? [...exp.focusMetrics] : [...DEFAULT_FOCUS_METRICS],
    notes: exp.notes ?? '',
  };
}

export function parseTagList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

export function draftInput(draft: ExperimentDraft): ExperimentInput {
  return {
    title: draft.title.trim(),
    category: draft.category,
    status: draft.status,
    startAt: draft.startAt,
    endAt: hasExperimentEndDate(draft.status) && draft.endAt ? draft.endAt : undefined,
    projectIds: draft.projectIds,
    agentTags: parseTagList(draft.agentTagsRaw),
    issueTags: parseTagList(draft.issueTagsRaw),
    focusMetrics: draft.focusMetrics.length > 0 ? draft.focusMetrics : undefined,
    notes: draft.notes.trim() || undefined,
  };
}
