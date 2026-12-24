import { useState, type SubmitEvent } from 'react';
import { splitTags } from '@/domain/orchestratorRuns';
import { priorities, type Priority } from '@/domain/priority';
import { ISSUE_LIMITS, tagProblem, type NewRunIssue } from '@/domain/runIssues';
import { Input, Select, TextArea, type SelectOption, Panel } from '@/ui';
import { FormFooter } from './FormFooter';
import { useSave } from './useSave';

const PRIORITY_OPTIONS: readonly SelectOption<Priority>[] = priorities.map((value) => ({ value, label: value }));

const EMPTY = { title: '', details: '', priority: 'P2' as Priority, tags: '', cause: '' };

export function NewIssueForm({ onAdd, onClose }: { onAdd: (issue: NewRunIssue) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState(EMPTY);
  const { error, sending, save } = useSave('The issue was not added.');
  const change = (changes: Partial<typeof EMPTY>) => setDraft({ ...draft, ...changes });
  const title = draft.title.trim();
  const tags = splitTags(draft.tags);
  const problem = tagProblem(tags);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (title === '' || problem !== null) return;
    const process_cause = draft.cause.trim() === '' ? null : draft.cause.trim();
    save(() => onAdd({ title, details: draft.details, priority: draft.priority, tags, process_cause }), onClose);
  };

  return (
    <Panel as="form" padding="sm" onSubmit={submit} aria-label="New issue" className="space-y-3 bg-transparent">
      <label className="block space-y-1">
        <span className="text-style-label">Title</span>
        <Input
          maxLength={ISSUE_LIMITS.title}
          readOnly={sending}
          value={draft.title}
          onChange={(event) => change({ title: event.target.value })}
          className="w-full"
        />
      </label>
      <label className="block space-y-1">
        <span className="text-style-label">Details</span>
        <TextArea
          rows={3}
          maxLength={ISSUE_LIMITS.text}
          readOnly={sending}
          value={draft.details}
          onChange={(event) => change({ details: event.target.value })}
        />
      </label>
      <div className="flex flex-wrap gap-3">
        <label className="block space-y-1">
          <span className="text-style-label">Priority</span>
          <Select value={draft.priority} options={PRIORITY_OPTIONS} onChange={(priority) => change({ priority })} disabled={sending} />
        </label>
        <label className="block min-w-48 flex-1 space-y-1">
          <span className="text-style-label">Tags, separated by commas</span>
          <Input readOnly={sending} value={draft.tags} onChange={(event) => change({ tags: event.target.value })} className="w-full" />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="text-style-label">Why the process let it happen, if you know</span>
        <Input
          maxLength={ISSUE_LIMITS.text}
          readOnly={sending}
          value={draft.cause}
          onChange={(event) => change({ cause: event.target.value })}
          className="w-full"
        />
      </label>
      <FormFooter
        error={error ?? problem}
        submitLabel="Add issue"
        disabled={sending || title === '' || problem !== null}
        sending={sending}
        onCancel={onClose}
      />
    </Panel>
  );
}
