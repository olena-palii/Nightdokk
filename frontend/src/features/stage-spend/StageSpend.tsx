import { formatMinutes, formatTokens } from '@/domain/format';
import { SPEND_STAGES, stageSpend, TIME_PARTS, type ProfileSpend, type TimePart } from '@/domain/stageSpend';
import type { Run } from '@/domain/types';
import { ProfileName } from '@/features/review-reports/ProfileName';
import { InfoHint, Panel } from '@/ui';

const PARTS: Record<TimePart, { label: string; className: string }> = {
  work: { label: 'Work', className: 'chart-work' },
  checks: { label: 'Checks', className: 'chart-checks' },
  agent_review: { label: 'Agent review', className: 'chart-review' },
  waiting: { label: 'Waiting for you', className: 'chart-waiting' },
};

interface Measure {
  name: string;
  parts: readonly TimePart[];
  byPart: (row: ProfileSpend) => Partial<Record<TimePart, number>>;
  perAccepted: (row: ProfileSpend) => number | null;
  format: (value: number) => string;
  best: string;
  verb: string;
}

const TOKENS: Measure = {
  name: 'Tokens',
  parts: SPEND_STAGES,
  byPart: (row) => row.tokensByStage,
  perAccepted: (row) => row.tokensPerAccepted,
  format: formatTokens,
  best: 'the cheapest',
  verb: 'costs',
};

const TIME: Measure = {
  name: 'Time',
  parts: TIME_PARTS,
  byPart: (row) => row.minutesByPart,
  perAccepted: (row) => row.minutesPerAccepted,
  format: formatMinutes,
  best: 'the fastest',
  verb: 'takes',
};

const share = (part: number, whole: number) => (whole > 0 ? Math.round((100 * part) / whole) : 0);

function headline(rows: readonly ProfileSpend[], measure: Measure): string {
  const known = rows
    .flatMap((row) => {
      const value = measure.perAccepted(row);
      return value === null ? [] : [{ profile: row.profile, value }];
    })
    .sort((a, b) => a.value - b.value);
  const least = known[0];
  const most = known.at(-1);
  if (!least || !most) return 'No profile has an accepted change yet.';
  if (least === most) return `Only ${least.profile} has an accepted change.`;
  return `${least.profile} is ${measure.best}. ${most.profile} ${measure.verb} ${(most.value / Math.max(1, least.value)).toFixed(1)} times as much.`;
}

function SpendRow({ row, peak, measure }: { row: ProfileSpend; peak: number; measure: Measure }) {
  const byPart = measure.byPart(row);
  const amount = (part: TimePart) => byPart[part] ?? 0;
  const whole = measure.parts.reduce((sum, part) => sum + amount(part), 0);
  const perAccepted = measure.perAccepted(row);
  const words = measure.parts.map((part) => `${PARTS[part].label} ${String(share(amount(part), whole))}%`).join(', ');
  const length = Math.max(0.15, (perAccepted ?? 0) / peak);
  return (
    <li className="grid grid-cols-1 items-center gap-x-3 gap-y-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <ProfileName profile={row.profile} />
      <div className="flex min-w-0 items-center gap-3">
        <div
          role="img"
          aria-label={`${row.profile}: ${words}`}
          className="chart-stack flex bar-height-7 shrink-0 overflow-hidden"
          style={{ width: `calc((100% - 7rem) * ${String(length)})` }}>
          {measure.parts
            .filter((part) => amount(part) > 0)
            .map((part) => (
              <div
                key={part}
                title={`${PARTS[part].label}: ${measure.format(amount(part))}`}
                className={`@container grid place-items-center overflow-hidden ${PARTS[part].className}`}
                style={{ flexGrow: amount(part) }}>
                {share(amount(part), whole) >= 8 && (
                  <span className="bar-figure hidden @min-[2.25rem]:block">{share(amount(part), whole)}%</span>
                )}
              </div>
            ))}
        </div>
        {perAccepted === null ? (
          <span className="text-style-caption">none accepted</span>
        ) : (
          <b className="tabular-nums text-style-title whitespace-nowrap text-heading">
            <span className="column-figure bar-total">{measure.format(perAccepted)}</span>
          </b>
        )}
      </div>
    </li>
  );
}

function Chart({ rows, measure }: { rows: readonly ProfileSpend[]; measure: Measure }) {
  const peak = Math.max(1, ...rows.map((row) => measure.perAccepted(row) ?? 0));
  return (
    <section aria-label={`${measure.name} per accepted change`} className="space-y-3">
      <h3 className="text-style-subheading">{measure.name}</h3>
      <p className="text-style-body">{headline(rows, measure)}</p>
      <ul aria-label={`${measure.name} per accepted change by profile`} className="space-y-3">
        {rows.map((row) => (
          <SpendRow key={row.profile} row={row} peak={peak} measure={measure} />
        ))}
      </ul>
      <ul aria-label={`${measure.name} parts`} className="flex flex-wrap gap-3 text-style-caption sm:pl-[calc(8rem+var(--spacing)*3)]">
        {measure.parts.map((part) => (
          <li key={part} className="flex items-center gap-1.5">
            <span className={`chart-swatch ${PARTS[part].className}`} />
            {PARTS[part].label}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StageSpend({ runs }: { runs: readonly Run[] }) {
  const rows = stageSpend(runs);
  return (
    <Panel padding="md" className="min-w-0 space-y-4">
      <div className="flex items-center gap-1">
        <h2 className="text-style-heading">Cost of one accepted change, by profile</h2>
        <InfoHint label="How the cost is counted">
          <p>An accepted change is a run you approved and merged.</p>
          <p>Failed runs of the same profile are added to its bill.</p>
          <p>Waiting for you is the time between an agent’s question and your answer.</p>
          <p>Shorter is better.</p>
        </InfoHint>
      </div>
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 xl:grid-cols-2">
        <Chart rows={rows} measure={TOKENS} />
        <Chart rows={rows} measure={TIME} />
      </div>
    </Panel>
  );
}
