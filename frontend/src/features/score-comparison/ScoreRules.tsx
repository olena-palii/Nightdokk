import { COMPARISON_AXES, COMPARISON_AXIS_IDS, MIN_COMPARED_RUNS } from '@/domain/groupComparison';
import { InfoHint } from '@/ui';
import { AXIS_WORDS } from './ScoreRadar';

export function ScoreRules() {
  return (
    <InfoHint label="How the score is counted">
      <p className="text-text">
        Score is the mean of five shares of finished runs, out of 100. It needs {MIN_COMPARED_RUNS} finished runs.
      </p>
      <dl className="space-y-1">
        {COMPARISON_AXIS_IDS.map((axis) => (
          <div key={axis} className="grid grid-cols-[6.5rem_1fr] gap-2">
            <dt className="font-bold text-text">{AXIS_WORDS[axis]}</dt>
            <dd>{COMPARISON_AXES[axis].label}</dd>
          </div>
        ))}
      </dl>
    </InfoHint>
  );
}
