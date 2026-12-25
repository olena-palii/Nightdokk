import { useState } from 'react';

import { TODAY } from '@/domain/today';
import { coreFocusMetrics, type ExperimentCategory, type ExperimentStatus, type FocusMetric } from '@/domain/types';
import { Button, Chip, Dialog, DialogActions, Input, Select, type SelectOption } from '@/ui';
import { draftDateProblems, draftInput, parseTagList, type DateField, type ExperimentDraft, type ExperimentInput } from './experimentDraft';
import {
  EXPERIMENT_CATEGORIES,
  EXPERIMENT_STATUSES,
  focusMetricLabel,
  hasExperimentEndDate,
  MAX_FOCUS_METRICS,
} from '@/features/experiment-options/experimentStatus';

const EXPERIMENT_STATUS_OPTIONS: readonly SelectOption<ExperimentStatus>[] = EXPERIMENT_STATUSES.map(({ id, label }) => ({
  value: id,
  label,
}));
const EXPERIMENT_CATEGORY_OPTIONS: readonly SelectOption<ExperimentCategory>[] = EXPERIMENT_CATEGORIES.map(({ id, label }) => ({
  value: id,
  label,
}));

interface DraftProps {
  draft: ExperimentDraft;
  onChange: (draft: ExperimentDraft) => void;
}

interface DateProps {
  problem: (field: DateField) => string | undefined;
  onLeave: (field: DateField) => void;
}

function TextField({
  id,
  label,
  value,
  placeholder,
  dateTime,
  problem,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  value: string;
  placeholder?: string;
  dateTime?: boolean;
  problem?: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
}) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-style-label block">
        {label}
      </label>
      <Input
        id={id}
        type="text"
        inputMode={dateTime ? 'numeric' : undefined}
        placeholder={dateTime ? 'YYYY-MM-DD HH:MM' : placeholder}
        value={dateTime ? value.replace('T', ' ') : value}
        onChange={(event) => onChange(dateTime ? event.target.value.replace(' ', 'T') : event.target.value)}
        onBlur={onBlur}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
        className="w-full"
      />
      {problem && (
        <p id={`${id}-problem`} className="text-style-caption text-danger-text">
          {problem}
        </p>
      )}
    </div>
  );
}

function StatusFields({ draft, onChange, problem, onLeave }: DraftProps & DateProps) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="space-y-1">
        <label htmlFor="exp-category" className="text-style-label block">
          Category
        </label>
        <Select
          id="exp-category"
          value={draft.category}
          options={EXPERIMENT_CATEGORY_OPTIONS}
          onChange={(category) => onChange({ ...draft, category })}
          className="w-full"
        />
      </div>
      <div className="space-y-1">
        <label htmlFor="exp-status" className="text-style-label block">
          Status
        </label>
        <Select
          id="exp-status"
          value={draft.status}
          options={EXPERIMENT_STATUS_OPTIONS}
          onChange={(status) =>
            onChange({
              ...draft,
              status,
              endAt: hasExperimentEndDate(status) ? draft.endAt || `${TODAY}T12:00` : '',
            })
          }
          className="w-full"
        />
      </div>
      {hasExperimentEndDate(draft.status) ? (
        <TextField
          id="exp-end-at"
          label="End date & time"
          dateTime
          value={draft.endAt}
          problem={problem('endAt')}
          onBlur={() => onLeave('endAt')}
          onChange={(endAt) => onChange({ ...draft, endAt })}
        />
      ) : null}
    </div>
  );
}

function ProjectChips({ draft, onChange, projects }: DraftProps & { projects: readonly { id: string; name: string }[] }) {
  const toggle = (id: string) => {
    const exists = draft.projectIds.includes(id);
    onChange({
      ...draft,
      projectIds: exists ? draft.projectIds.filter((item) => item !== id) : [...draft.projectIds, id],
    });
  };
  return (
    <div className="space-y-1">
      <span className="text-style-label block">Projects</span>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Experiment projects">
        {projects.map((project) => (
          <Chip key={project.id} selected={draft.projectIds.includes(project.id)} onClick={() => toggle(project.id)}>
            {project.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function FocusMetricsChips({ draft, onChange }: DraftProps) {
  const issueMetrics: FocusMetric[] = parseTagList(draft.issueTagsRaw).map((tag): FocusMetric => `issue:${tag}`);
  const options: FocusMetric[] = Array.from(new Set<FocusMetric>([...coreFocusMetrics, ...issueMetrics, ...draft.focusMetrics]));
  const atLimit = draft.focusMetrics.length >= MAX_FOCUS_METRICS;

  const toggle = (metric: FocusMetric) => {
    const selected = draft.focusMetrics.includes(metric);
    if (selected) {
      onChange({ ...draft, focusMetrics: draft.focusMetrics.filter((item) => item !== metric) });
    } else if (!atLimit) {
      onChange({ ...draft, focusMetrics: [...draft.focusMetrics, metric] });
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-style-label">Focus metrics (up to {MAX_FOCUS_METRICS})</span>
        <span className="text-style-caption tabular-nums">
          {draft.focusMetrics.length} / {MAX_FOCUS_METRICS} selected
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Experiment focus metrics">
        {options.map((metric) => {
          const selected = draft.focusMetrics.includes(metric);
          const disabled = !selected && atLimit;
          return (
            <Chip
              key={metric}
              selected={selected}
              disabled={disabled}
              className={disabled ? 'opacity-45 cursor-not-allowed' : undefined}
              onClick={() => toggle(metric)}>
              {focusMetricLabel(metric)}
            </Chip>
          );
        })}
      </div>
    </div>
  );
}

function ExperimentForm({
  draft,
  onChange,
  projects,
  onCancel,
  onSave,
}: DraftProps & {
  projects: readonly { id: string; name: string }[];
  onCancel: () => void;
  onSave: (id: string | null, input: ExperimentInput) => void;
}) {
  const [shown, setShown] = useState<ReadonlySet<DateField>>(new Set());
  const problems = draftDateProblems(draft);
  const problem = (field: DateField) => (shown.has(field) ? problems[field] : undefined);
  const show = (field: DateField) => setShown((previous) => new Set(previous).add(field));

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const input = draftInput(draft);
        if (!input.title) return;
        if (problems.startAt || problems.endAt) {
          setShown(new Set<DateField>(['startAt', 'endAt']));
          return;
        }
        onSave(draft.id, input);
      }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          id="exp-title"
          label="Experiment title"
          placeholder="Enter title..."
          value={draft.title}
          onChange={(title) => onChange({ ...draft, title })}
        />
        <TextField
          id="exp-start-at"
          label="Start date & time"
          dateTime
          value={draft.startAt}
          problem={problem('startAt')}
          onBlur={() => show('startAt')}
          onChange={(startAt) => onChange({ ...draft, startAt })}
        />
      </div>

      <StatusFields draft={draft} onChange={onChange} problem={problem} onLeave={show} />
      <ProjectChips draft={draft} onChange={onChange} projects={projects} />

      <div className="grid gap-3 sm:grid-cols-2">
        <TextField
          id="exp-agent-tags"
          label="Agent tags (comma-separated)"
          placeholder="e.g. coder, reviewer, claude"
          value={draft.agentTagsRaw}
          onChange={(agentTagsRaw) => onChange({ ...draft, agentTagsRaw })}
        />
        <TextField
          id="exp-issue-tags"
          label="Affected issue tags (comma-separated)"
          placeholder="e.g. ui-tokens, agent-loop"
          value={draft.issueTagsRaw}
          onChange={(issueTagsRaw) => onChange({ ...draft, issueTagsRaw })}
        />
      </div>

      <FocusMetricsChips draft={draft} onChange={onChange} />

      <TextField
        id="exp-notes"
        label="Expected effect"
        placeholder="Describe expected impact..."
        value={draft.notes}
        onChange={(notes) => onChange({ ...draft, notes })}
      />

      <DialogActions>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" disabled={!draft.title.trim()}>
          {draft.id ? 'Save changes' : 'Save experiment'}
        </Button>
      </DialogActions>
    </form>
  );
}

export function ExperimentDialog({
  draft,
  projects,
  onChange,
  onClose,
  onSave,
}: {
  draft: ExperimentDraft | null;
  projects: readonly { id: string; name: string }[];
  onChange: (draft: ExperimentDraft) => void;
  onClose: () => void;
  onSave: (id: string | null, input: ExperimentInput) => void;
}) {
  return (
    <Dialog open={draft !== null} title={draft?.id ? 'Edit Experiment' : 'Create Experiment'} className="max-w-xl" onClose={onClose}>
      {draft ? <ExperimentForm draft={draft} onChange={onChange} projects={projects} onCancel={onClose} onSave={onSave} /> : null}
    </Dialog>
  );
}
