import { useState } from 'react';
import { journalCounts, journalView, runJournal, type JournalKind, type JournalTab } from '@/domain/runDecisions';
import type { Run } from '@/domain/types';
import { useIssuesStore } from '@/store/issues';
import { useRunDecisionsStore } from '@/store/runDecisions';
import { EmptyState, InfoHint, Switch } from '@/ui';
import { JournalRow } from './JournalRow';

const KIND_ORDER: readonly JournalKind[] = ['decision', 'blocker', 'action'];

export function RunDecisions({ run, onOpen }: { run: Run; onOpen: (tab: JournalTab) => void }) {
  const { issues } = useIssuesStore();
  const [withActions, setWithActions] = useState(false);
  const { journals } = useRunDecisionsStore();
  const entries = runJournal(run, issues, journals[run.id]);
  const counts = journalCounts(entries);
  const shown = journalView(entries, withActions);
  const summary = KIND_ORDER.map((kind) => `${String(counts[kind])} ${kind}${counts[kind] === 1 ? '' : 's'}`).join(' · ');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p role="status" className="text-style-label text-heading tabular-nums">
          {summary}
        </p>
        <InfoHint label="About the journal">
          <p>A decision is a choice the coordinator made for you, with its reason.</p>
          <p>A blocker is something it could not settle alone: a question to you or an error.</p>
          <p>An action is an ordinary step, such as handing work to another agent.</p>
        </InfoHint>
        <label className="ml-auto inline-flex items-center gap-2 text-style-caption">
          Show actions
          <Switch aria-label="Show actions" checked={withActions} disabled={counts.action === 0} onCheckedChange={setWithActions} />
        </label>
      </div>
      {shown.length === 0 ? (
        <EmptyState>{entries.length === 0 ? 'Nothing recorded yet.' : 'No decisions or blockers yet.'}</EmptyState>
      ) : (
        <ol aria-label="Coordinator journal" className="space-y-2">
          {shown.map((entry) => (
            <JournalRow key={entry.id} entry={entry} onOpen={onOpen} />
          ))}
        </ol>
      )}
    </div>
  );
}
