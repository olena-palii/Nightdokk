import { useState } from 'react';
import { priorities, type Priority } from '@/domain/priority';
import type { IssueDialogMode } from '@/domain/route';
import type { IssueRecord } from '@/domain/types';

import { Button, Dialog, EmptyState, Input, Select, type SelectOption } from '@/ui';
import { IssueTaskLinker } from '@/features/issue-task-link/IssueTaskLinks';
import { useIssueTaskLinker } from '@/features/issue-task-link/useIssueTaskLinker';
import { useProjectsStore } from '@/store/projects';
import { useIssuesStore } from '@/store/issues';

const SEVERITY_OPTIONS: readonly SelectOption<Priority>[] = priorities.map((value) => ({ value, label: value }));
const STATE_OPTIONS: readonly SelectOption<IssueRecord['state']>[] = [
  { value: 'open', label: 'Open' },
  { value: 'resolved', label: 'Resolved' },
];

interface IssueDraft {
  title: string;
  projectId: string;
  severity: Priority;
  state: IssueRecord['state'];
  tagsRaw: string;
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  );
}

function initialDraft(existing: IssueRecord | null, fallbackProjectId: string): IssueDraft {
  if (existing) {
    return {
      title: existing.title,
      projectId: existing.projectId,
      severity: existing.severity,
      state: existing.state,
      tagsRaw: existing.tags.join(', '),
    };
  }
  return { title: '', projectId: fallbackProjectId, severity: 'P2', state: 'open', tagsRaw: '' };
}

function LinkedTasksSection({ issue }: { issue: IssueRecord }) {
  const { linker } = useIssueTaskLinker(issue);
  return (
    <section aria-label="Fixed by tasks" className="space-y-2 border-t border-divider pt-3">
      <h3 className="text-style-overline">Fixed by</h3>
      <IssueTaskLinker {...linker} />
    </section>
  );
}

function IssueFormBody({ existing, onClose }: { existing: IssueRecord | null; onClose: () => void }) {
  const { projects, selectedProjectIds } = useProjectsStore();
  const { addIssue, updateIssue } = useIssuesStore();
  const [firstSelected] = selectedProjectIds;
  if (firstSelected === undefined) throw new Error('No project is selected');
  const [draft, setDraft] = useState<IssueDraft>(() => initialDraft(existing, firstSelected));

  const projectOptions: SelectOption<string>[] = projects.map((project) => ({
    value: project.id,
    label: project.name,
  }));
  const trimmed = draft.title.trim();

  const handleSave = () => {
    if (!trimmed || !draft.projectId) return;
    const tags = parseTags(draft.tagsRaw);
    if (existing) {
      updateIssue(existing.id, { projectId: draft.projectId, title: trimmed, severity: draft.severity, state: draft.state, tags });
    } else {
      addIssue({ projectId: draft.projectId, title: trimmed, severity: draft.severity, tags });
    }
    onClose();
  };

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <label htmlFor="issue-title" className="text-style-label block">
          Title
        </label>
        <Input
          id="issue-title"
          placeholder="Describe the recurring issue or problem..."
          value={draft.title}
          onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          className="w-full"
        />
      </div>

      <div className={existing ? 'grid gap-3 sm:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'}>
        <div className="space-y-1">
          <label htmlFor="issue-project" className="text-style-label block">
            Project
          </label>
          <Select
            id="issue-project"
            value={draft.projectId}
            options={projectOptions}
            onChange={(projectId) => setDraft({ ...draft, projectId })}
            className="w-full"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor="issue-severity" className="text-style-label block">
            Severity
          </label>
          <Select
            id="issue-severity"
            value={draft.severity}
            options={SEVERITY_OPTIONS}
            onChange={(severity) => setDraft({ ...draft, severity })}
            className="w-full"
          />
        </div>
        {existing ? (
          <div className="space-y-1">
            <label htmlFor="issue-state" className="text-style-label block">
              State
            </label>
            <Select
              id="issue-state"
              value={draft.state}
              options={STATE_OPTIONS}
              onChange={(state) => setDraft({ ...draft, state })}
              className="w-full"
            />
          </div>
        ) : null}
      </div>

      <div className="space-y-1">
        <label htmlFor="issue-tags" className="text-style-label block">
          Tags (comma-separated)
        </label>
        <Input
          id="issue-tags"
          placeholder="e.g. ui-tokens, agent-loop"
          value={draft.tagsRaw}
          onChange={(event) => setDraft({ ...draft, tagsRaw: event.target.value })}
          className="w-full"
        />
      </div>

      {existing ? <LinkedTasksSection issue={existing} /> : null}

      <div className="flex items-center justify-end gap-2 border-t border-divider pt-3">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" variant="primary" size="sm" disabled={!trimmed || !draft.projectId} onClick={handleSave}>
          {existing ? 'Save' : 'Create issue'}
        </Button>
      </div>
    </div>
  );
}

export function IssueDialog({ mode, onClose }: { mode: IssueDialogMode | null; onClose: () => void }) {
  const { issues } = useIssuesStore();
  if (mode === null) return null;
  if (mode.kind === 'create') {
    return (
      <Dialog open title="New issue" className="max-w-xl" onClose={onClose}>
        <IssueFormBody existing={null} onClose={onClose} />
      </Dialog>
    );
  }
  const existing = issues.find((item) => item.id === mode.issueId);
  return (
    <Dialog open title={existing ? `Edit ${existing.key}` : 'Edit issue'} className="max-w-xl" onClose={onClose}>
      {existing ? (
        <IssueFormBody key={existing.id} existing={existing} onClose={onClose} />
      ) : (
        <EmptyState>No issue with id “{mode.issueId}”.</EmptyState>
      )}
    </Dialog>
  );
}
