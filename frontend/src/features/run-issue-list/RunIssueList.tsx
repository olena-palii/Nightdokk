import { useState } from 'react';
import { DECISION_LABELS, originLine, SOURCE_LABELS, type RunIssue } from '@/domain/runIssues';
import { PriorityBadge } from '@/features/priority-badge/PriorityBadge';
import { useRunIssuesStore, type RunIssuesLoad } from '@/store/runIssues';
import { Button, EmptyState, TagList, Panel } from '@/ui';
import { DecisionForm } from './DecisionForm';
import { NewIssueForm } from './NewIssueForm';

function usefulText(useful: boolean | null) {
  if (useful === null) return '';
  return useful ? ' · useful' : ' · not useful';
}

function Decision({ issue }: { issue: RunIssue }) {
  const { decision } = issue;
  if (decision === null) return <p className="text-style-caption text-text-muted">No decision yet.</p>;
  return (
    <p className="text-style-body">
      <span className="font-medium">{DECISION_LABELS[decision.kind]}</span>
      {usefulText(decision.useful)}: {decision.reason}
    </p>
  );
}

function IssueItem({ issue }: { issue: RunIssue }) {
  const { decide } = useRunIssuesStore();
  const [deciding, setDeciding] = useState(false);
  return (
    <Panel as="li" padding="sm" className="space-y-1 bg-transparent">
      <div className="flex flex-wrap items-center gap-2">
        <PriorityBadge priority={issue.priority} />
        <span className="text-style-body font-medium">{issue.title}</span>
        <span className="text-style-caption text-text-muted">
          {SOURCE_LABELS[issue.source]}
          {issue.found_by === null ? '' : ` · ${issue.found_by}`}
        </span>
      </div>
      {issue.origin ? <p className="text-style-caption text-text-muted">{originLine(issue.origin)}</p> : null}
      {issue.details === '' ? null : <p className="text-style-body whitespace-pre-line">{issue.details}</p>}
      {issue.process_cause === null ? null : (
        <p className="text-style-caption text-text-muted">Why the process let it happen: {issue.process_cause}</p>
      )}
      <TagList tags={[...issue.tags]} />
      <Decision issue={issue} />
      {deciding ? (
        <DecisionForm issue={issue} onDecide={(decision) => decide(issue.id, decision)} onClose={() => setDeciding(false)} />
      ) : (
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${issue.decision === null ? 'Decide' : 'Change decision for'} ${issue.title}`}
          onClick={() => setDeciding(true)}>
          {issue.decision === null ? 'Decide' : 'Change decision'}
        </Button>
      )}
    </Panel>
  );
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="text-style-body text-danger-text">
      {children}
    </p>
  );
}

function Issues({ load, retry }: { load: RunIssuesLoad; retry: () => void }) {
  if (load.phase === 'loading') return <EmptyState className="py-2">Loading…</EmptyState>;
  if (load.phase === 'failed') {
    return (
      <>
        <Problem>{`The issues could not be loaded: ${load.message}`}</Problem>
        <Button size="sm" onClick={retry}>
          Retry
        </Button>
      </>
    );
  }
  return (
    <>
      {load.refreshError === null ? null : <Problem>{`The issues could not be refreshed: ${load.refreshError}`}</Problem>}
      {load.issues.length === 0 ? (
        <EmptyState className="py-2">No issues.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {load.issues.map((issue) => (
            <IssueItem key={issue.id} issue={issue} />
          ))}
        </ul>
      )}
    </>
  );
}

export function RunIssueList() {
  const { load, add, retry } = useRunIssuesStore();
  const [adding, setAdding] = useState(false);
  return (
    <section aria-label="Issues" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-style-heading">Issues</h2>
        {adding || load.phase !== 'found' ? null : (
          <Button size="sm" onClick={() => setAdding(true)}>
            Add issue
          </Button>
        )}
      </div>
      {adding ? <NewIssueForm onAdd={add} onClose={() => setAdding(false)} /> : null}
      <Issues load={load} retry={retry} />
    </section>
  );
}
