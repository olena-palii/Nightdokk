import { useState } from 'react';

import { priorities, type Priority } from '@/domain/priority';
import { DECISION_LABELS, originLine } from '@/domain/runIssues';
import type { Run } from '@/domain/types';
import { Badge, Button, EmptyState, Input, Select, TagList, Panel } from '@/ui';
import { LoopLink } from '@/features/loop-links/LoopLink';
import { useLoopLinks } from '@/features/loop-links/loopLinks';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { useIssuesStore } from '@/store/issues';

const SEVERITY_OPTIONS = priorities.map((value) => ({ value, label: value }));

export function RunIssues({ run }: { run: Run }) {
  const { issues, addRunIssue } = useIssuesStore();
  const { openTag } = useLoopLinks();
  const [title, setTitle] = useState('');
  const [tags, setTags] = useState('');
  const [severity, setSeverity] = useState<Priority>('P2');
  const runIssues = issues.filter((issue) => issue.runId === run.id);

  return (
    <div className="space-y-4">
      <form
        aria-label="Log an issue"
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim()) return;
          addRunIssue(run.id, {
            title: title.trim(),
            severity,
            tags: tags
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean),
          });
          setTitle('');
          setTags('');
          setSeverity('P2');
        }}>
        <Input
          aria-label="Issue title"
          placeholder="What went wrong in this run?"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          className="min-w-52 flex-1"
        />
        <Input
          aria-label="Issue tags"
          placeholder="Tags, separated by commas"
          value={tags}
          onChange={(event) => setTags(event.target.value)}
          className="w-52"
        />
        <Select aria-label="Issue severity" value={severity} onChange={setSeverity} options={SEVERITY_OPTIONS} />
        <Button type="submit" disabled={!title.trim()}>
          Log issue
        </Button>
      </form>

      {runIssues.length === 0 ? (
        <EmptyState>No issues logged for this run.</EmptyState>
      ) : (
        <Panel as="ul" aria-label="Run issues" className="divide-y divide-divider bg-transparent">
          {runIssues.map((issue) => (
            <li key={issue.id} className="flex flex-wrap items-start gap-2 px-3 py-2">
              {issue.state === 'resolved' ? <Badge tone="quiet">resolved</Badge> : <PriorityBadge priority={issue.severity} />}
              <div className="min-w-0 flex-1 space-y-1">
                <p className="text-style-label text-heading">{issue.title}</p>
                <p className="text-style-caption">{issue.source === 'agent' ? 'Agent finding' : 'My review'}</p>
                {issue.origin ? <p className="text-style-caption text-text-muted">{originLine(issue.origin)}</p> : null}
                {issue.decision ? (
                  <p className="text-style-caption [overflow-wrap:anywhere]">
                    <span className="font-bold text-text">{DECISION_LABELS[issue.decision.kind]}.</span> {issue.decision.reason}
                  </p>
                ) : null}
                <TagList tags={issue.tags} renderTag={(tag) => <LoopLink onClick={() => openTag(tag)}>{tag}</LoopLink>} />
              </div>
              <span className="text-style-caption tabular-nums">{issue.date}</span>
            </li>
          ))}
        </Panel>
      )}
    </div>
  );
}
