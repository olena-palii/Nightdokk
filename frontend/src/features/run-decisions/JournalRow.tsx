import { ArrowRight } from 'lucide-react';
import { formatMinutes } from '@/domain/format';
import type { JournalEntry, JournalKind, JournalTab } from '@/domain/runDecisions';
import { AgentName, AgentPortrait } from '@/features/run-agent/RunAgent';
import { Badge, cx, focusRing, type StatusTone, Panel } from '@/ui';

const KINDS: Record<JournalKind, { row: string; badge: { tone: StatusTone; label: string } | null }> = {
  decision: { row: 'border-attention bg-attention-soft', badge: { tone: 'attention', label: 'Decision' } },
  blocker: { row: 'border-danger bg-danger-soft', badge: { tone: 'danger', label: 'Blocker' } },
  action: { row: 'bg-transparent', badge: null },
};

function Note({ term, children }: { term: string; children: string }) {
  return (
    <div className="flex gap-2">
      <dt className="w-12 shrink-0 text-style-caption font-semibold">{term}</dt>
      <dd className="min-w-0 flex-1 text-style-body [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function JournalRow({ entry, onOpen }: { entry: JournalEntry; onOpen: (tab: JournalTab) => void }) {
  const { row, badge } = KINDS[entry.kind];
  const { link, who } = entry;
  const agent = { agent: who.name, profile: who.role, stage: 'implement', status: { state: 'completed' } } as const;
  return (
    <Panel as="li" data-kind={entry.kind} className={cx('min-w-0 space-y-1.5 px-3 py-2', row)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-style-caption" data-member={who.name}>
        <AgentPortrait run={agent} />
        <span>
          <AgentName run={agent} /> · {who.role}
        </span>
        <span className="tabular-nums" title="Minutes into the run">
          {formatMinutes(entry.atMin)}
        </span>
        {badge && (
          <Badge tone={badge.tone} className="ml-auto">
            {badge.label}
          </Badge>
        )}
      </div>
      <p className="text-style-label text-heading [overflow-wrap:anywhere]">{entry.what}</p>
      <dl className="space-y-0.5">
        {entry.kind === 'decision' && <Note term="Why">{entry.why}</Note>}
        <Note term="Result">{entry.result}</Note>
      </dl>
      {link && (
        <button
          type="button"
          className={cx('inline-flex items-center gap-1 text-style-caption font-semibold text-action hover:underline', focusRing)}
          onClick={() => onOpen(link.tab)}>
          {link.label}
          <ArrowRight size={14} aria-hidden />
        </button>
      )}
    </Panel>
  );
}
