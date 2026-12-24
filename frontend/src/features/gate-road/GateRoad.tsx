import { gateRoad, type GateStop, type ReturnGate } from '@/domain/efficiency';
import type { Run } from '@/domain/types';
import { InfoHint, Panel, cx } from '@/ui';

const GATE_NAMES: Record<ReturnGate, string> = { checks: 'Checks', agent_review: 'Agent review', review: 'Your review' };
const pct = (share: number | null) => (share === null ? '—' : `${String(Math.round(share * 100))}%`);

function Station({ stop, weakest }: { stop: GateStop; weakest: boolean }) {
  return (
    <li
      aria-label={`${GATE_NAMES[stop.gate]}${weakest ? ', the weakest gate' : ''}`}
      className={cx(
        'relative min-w-0 flex-1 space-y-2 border rounded-panel bg-surface-elevated p-panel-sm',
        weakest ? 'border-danger' : 'border-border',
      )}>
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h3 className="text-style-subheading">{GATE_NAMES[stop.gate]}</h3>
        {weakest && (
          <span className="bg-danger-soft px-2 rounded-badge py-0.5 text-style-caption font-bold whitespace-nowrap text-danger-text">
            Weakest gate
          </span>
        )}
      </div>
      <p className="tabular-nums text-heading">
        <b className="text-style-title">{pct(stop.share)}</b> <span className="text-style-caption">sent back</span>
      </p>
      <div aria-hidden className="chart-stack flex bar-height-2 overflow-hidden">
        <div className="chart-bad" style={{ width: pct(stop.share ?? 0) }} />
        <div className="flex-1 chart-good" />
      </div>
      <p className="text-style-caption">
        Stopped {stop.sentBack} of {stop.reached} runs that reached it, {stop.times} {stop.times === 1 ? 'time' : 'times'} in all.
      </p>
      <p className="text-style-caption">
        {stop.reason && stop.reason.count > 1 ? (
          <>
            Most often: <b className="text-text">{stop.reason.text}</b> ({stop.reason.count})
          </>
        ) : stop.reason ? (
          <>
            No reason came up twice. Latest: <b className="text-text">{stop.reason.text}</b>
          </>
        ) : (
          'Nothing sent back yet.'
        )}
      </p>
    </li>
  );
}

export function GateRoad({ runs }: { runs: readonly Run[] }) {
  const { gates, weakest } = gateRoad(runs);
  return (
    <Panel padding="md" className="space-y-3">
      <div className="flex items-center gap-1">
        <h2 className="text-style-heading">Which gate sends work back most?</h2>
        <InfoHint label="How to read the gates">
          <p>Each run starts in Work and passes the gates from left to right.</p>
          <p>A gate that stops a run sends it back to Work.</p>
        </InfoHint>
      </div>
      <p className="text-style-caption">
        {weakest
          ? `${GATE_NAMES[weakest]} stops the largest share of the runs that reach it.`
          : 'No gate stands out: none sent more back than the others.'}
      </p>
      <ol className="flex flex-col gap-2 md:flex-row md:items-stretch">
        <li className="grid place-items-center border rounded-panel border-dashed border-border px-4 py-2 text-style-label">Work</li>
        {gates.map((stop) => (
          <Station key={stop.gate} stop={stop} weakest={stop.gate === weakest} />
        ))}
        <li className="grid place-items-center border rounded-panel border-dashed border-border px-4 py-2 text-style-label">Merged</li>
      </ol>
    </Panel>
  );
}
