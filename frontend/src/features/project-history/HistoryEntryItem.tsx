import { formatTokens } from '@/domain/format';
import { STATE_LABEL } from '@/domain/orchestratorRuns';
import type { Run } from '@/domain/types';
import { cx, focusRing } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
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
}

export function HistoryEntryItem({ entry, run, onOpenRun }: HistoryEntryItemProps) {
  const { label, dotClass, textClass } = KINDS[entry.kind];
  const severalAgents = entry.contributions.length > 1;

  return (
    <li className="relative ml-1 flex gap-3 border-l border-border pb-3.5 pl-5">
      <span aria-hidden="true" className={cx('absolute top-1.5 -left-[4.5px] h-2 w-2 rounded-mark ring-3 ring-surface', dotClass)} />
      <time dateTime={`${entry.date}T${entry.time}`} className="w-9 shrink-0 pt-0.5 text-style-caption tabular-nums">
        {entry.time}
      </time>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-4">
          <h3 className="min-w-0 text-style-subheading">{entry.title}</h3>
          <span className="shrink-0 text-style-caption tabular-nums">
            {formatTokens(entryTokens(entry))}
            <span className="sr-only"> tokens</span>
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <span className={cx('text-style-caption', textClass)}>{label}</span>
          {run ? (
            <button
              type="button"
              aria-label={`Open ${entry.runId}`}
              onClick={() => onOpenRun(entry.runId)}
              className={cx(
                'cursor-pointer text-style-code text-text-secondary underline underline-offset-2 hover:text-heading',
                focusRing,
              )}>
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
      </div>
    </li>
  );
}
