import { formatTokens } from '@/domain/format';
import { Meter, Panel } from '@/ui';
import { DefinitionLink } from '@/features/definition-link/DefinitionLink';
import type { HistorySummary } from '@/domain/history';

const count = (value: number, noun: string) => `${String(value)} ${noun}${value === 1 ? '' : 's'}`;

export function HistoryTotals({ summary, cleanedUp }: { summary: HistorySummary; cleanedUp: number }) {
  return (
    <section aria-label="Project totals">
      <Panel padding="md" className="space-y-4">
        <div>
          <h2 className="text-style-overline">Total</h2>
          <p className="mt-1 text-style-title text-heading tabular-nums">{formatTokens(summary.tokens)} tokens</p>
          <p className="text-style-label tabular-nums">
            {count(summary.runs, 'run')} · {count(summary.activeDays, 'active day')}
          </p>
          {cleanedUp > 0 && (
            <p className="text-style-caption">
              {cleanedUp === 1 ? '1 of them was' : `${String(cleanedUp)} of them were`} cleaned up after merging, so the Agents page no
              longer lists {cleanedUp === 1 ? 'it' : 'them'}.
            </p>
          )}
        </div>
        <div>
          <h3 className="mb-2 text-style-overline">By definition</h3>
          <ul className="space-y-3">
            {summary.agents.map((agent) => (
              <li key={agent.name} className="space-y-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-style-label">
                    <DefinitionLink understated name={agent.agent} label={agent.name} />
                  </span>
                  <span className="text-style-label tabular-nums">
                    {formatTokens(agent.tokens)} · {agent.sharePct}%
                  </span>
                </div>
                <Meter value={agent.sharePct} label={`${agent.name} share of tokens`} />
              </li>
            ))}
          </ul>
        </div>
      </Panel>
    </section>
  );
}
