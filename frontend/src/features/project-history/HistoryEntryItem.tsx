import type { ReactNode } from 'react';
import { formatTokens } from '@/domain/format';
import { STATE_LABEL } from '@/domain/orchestratorRuns';
import type { Run } from '@/domain/types';
import { cx, focusRing } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import { HistoryRowShell } from './HistoryRowShell';
import { agentName, entryTokens, type HistoryEntry, type HistoryKind } from '@/domain/history';

const KINDS: Record<HistoryKind, { label: string; dotClass: string; textClass?: string }> = {
  merged: { label: 'Merged', dotClass: 'bg-success' },
  ready: { label: 'Ready for review', dotClass: 'bg-review' },
  started: { label: 'Started', dotClass: 'bg-border-strong' },
  failed: { label: 'Failed', dotClass: 'bg-danger', textClass: 'text-danger-text' },
  waiting: { label: STATE_LABEL.waiting_input, dotClass: 'bg-attention', textClass: 'text-attention-text' },
};

export interface HistoryEntryItemProps {
  entry: HistoryEntry;
  run: Run | undefined;
  onOpenRun: (runId: string) => void;
  action?: ReactNode;
  note?: ReactNode;
}

export function HistoryEntryItem({ entry, run, onOpenRun, action, note }: HistoryEntryItemProps) {
  const { label, dotClass, textClass } = KINDS[entry.kind];
  const severalAgents = entry.contributions.length > 1;

  return (
    <HistoryRowShell
      mark={<span aria-hidden="true" className={cx('absolute top-1.5 -left-[4.5px] h-2 w-2 rounded-dot ring-3 ring-surface', dotClass)} />}
      date={entry.date}
      time={entry.time}
      title={entry.title}
      tokens={
        <>
          {formatTokens(entryTokens(entry))}
          <span className="@lg:sr-only"> tokens</span>
        </>
      }
      action={action}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className={cx('text-style-caption', textClass)}>{label}</span>
        {run ? (
          <button
            type="button"
            aria-label={`Open ${entry.runId}`}
            onClick={() => onOpenRun(entry.runId)}
            className={cx('cursor-pointer text-style-code text-text-secondary underline underline-offset-2 hover:text-heading', focusRing)}>
            {entry.runId}
          </button>
        ) : (
          <span className="text-style-code text-text-muted">{entry.runId}</span>
        )}
        <ul aria-label="Agents" className="flex flex-wrap gap-x-3">
          {entry.contributions.map((contribution) => (
            <li key={agentName(contribution)} className="text-style-caption tabular-nums">
              <DefinitionLink name={contribution.agent} label={agentName(contribution)} />
              {severalAgents ? ` ${formatTokens(contribution.tokens)}` : null}
            </li>
          ))}
        </ul>
      </div>
      {note}
    </HistoryRowShell>
  );
}
