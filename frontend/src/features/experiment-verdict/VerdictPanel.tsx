import { Panel } from '@/ui';
import { BeforeAfterBars } from './BeforeAfterBars';
import type { JudgedExperiment } from './useExperimentVerdict';
import { VerdictStamp } from './VerdictStamp';

export function VerdictPanel({ judged: { impact, verdict } }: { judged: JudgedExperiment }) {
  return (
    <Panel padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <VerdictStamp verdict={verdict} size="lg" />
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-style-heading">{verdict.sentence}</h2>
          {verdict.ownerCall ? <p className="text-style-caption">{verdict.ownerCall}</p> : null}
        </div>
        <span className="text-style-caption tabular-nums">
          Runs compared: {impact.sampleBefore} before · {impact.sampleAfter} after
        </span>
      </div>

      <BeforeAfterBars deltas={impact.deltas} />

      {impact.sideEffects.length > 0 ? (
        <div className="space-y-1">
          <div className="text-style-overline">Also moved, outside the watched metrics</div>
          <ul className="list-disc space-y-0.5 pl-5 text-style-caption text-text-secondary">
            {impact.sideEffects.map((effect) => (
              <li key={effect}>{effect}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </Panel>
  );
}
