import { useId, useState } from 'react';
import { ComparisonBars, cx, Select } from '@/ui';
import type { Usage } from '@/domain/usage';
import {
  count,
  formatAverage,
  metricLabels,
  uniqueRuns,
  usageMetrics,
  type DefinitionUsage,
  type UsageMetric,
} from '@/domain/usageMetrics';

const signedAverage = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const versionLabel = (version: number) => `v${String(version)}`;

function ChangeWord({ metric, from, to }: { metric: UsageMetric; from: number; to: number }) {
  if (metric === 'events' || formatAverage(from) === formatAverage(to)) return null;
  return to < from ? <span className="text-success-text">better</span> : <span className="text-attention-text">worse</span>;
}

interface VersionSelection {
  baseline: string;
  comparison: string;
}

export function VersionInsight({ definition, rows }: { definition: DefinitionUsage; rows: readonly Usage[] }) {
  const id = useId();
  const [selection, setSelection] = useState<VersionSelection>();
  const [latest, previous] = definition.versions;
  if (!latest || !previous) return null;

  const comparison = definition.versions.find(({ version }) => String(version) === selection?.comparison) ?? latest;
  const baseline =
    definition.versions.find(({ version }) => version !== comparison.version && String(version) === selection?.baseline) ??
    (comparison === latest ? previous : latest);
  const selected = { baseline: String(baseline.version), comparison: String(comparison.version) };
  const versions = [
    { slot: 'baseline', label: 'Baseline version', ...baseline },
    { slot: 'comparison', label: 'Comparison version', ...comparison },
  ] as const;
  const options = definition.versions.map(({ version }) => ({ value: String(version), label: versionLabel(version) }));

  function chooseVersion(slot: keyof VersionSelection, value: string) {
    const otherSlot = slot === 'baseline' ? 'comparison' : 'baseline';
    setSelection({
      ...selected,
      [slot]: value,
      [otherSlot]: value === selected[otherSlot] ? selected[slot] : selected[otherSlot],
    });
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="min-w-0 space-y-3 border rounded-panel border-border bg-surface-muted p-panel-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h4 id={`${id}-heading`} className="text-style-subheading">
          Compare versions
        </h4>
        <p className="text-style-caption">{count(definition.versions.length, 'version')} with recorded runs</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {versions.map(({ slot, label, version, totals }) => {
          const issues = uniqueRuns(rows.filter((row) => row.name === definition.name && row.version === version)).flatMap(
            (run) => run.issues,
          );
          const agent = issues.filter(({ source }) => source === 'agent').length;

          return (
            <div key={slot} className="min-w-0 space-y-1.5">
              <label htmlFor={`${id}-${slot}`} className="flex items-center gap-1.5 text-style-label">
                <span aria-hidden="true" className={cx('size-2 rounded-mark', slot === 'comparison' ? 'bg-accent' : 'bg-text-muted')} />
                {label}
              </label>
              <Select
                id={`${id}-${slot}`}
                aria-describedby={`${id}-${slot}-runs`}
                className="w-full"
                options={options}
                value={selected[slot]}
                onChange={(value) => chooseVersion(slot, value)}
              />
              <p id={`${id}-${slot}-runs`} className="flex flex-wrap gap-x-2 gap-y-0.5 text-style-caption tabular-nums">
                <span>{count(totals.runs, 'run')}</span>
                <span>
                  Agent findings {agent} · My review {issues.length - agent}
                </span>
              </p>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2">
        {usageMetrics.map((metric) => {
          const bars = versions.map(({ slot, version, totals }) => ({
            label: versionLabel(version),
            value: totals[metric] / totals.runs,
            highlighted: slot === 'comparison',
          }));
          const difference = comparison.totals[metric] / comparison.totals.runs - baseline.totals[metric] / baseline.totals.runs;

          return (
            <section
              key={metric}
              aria-labelledby={`${id}-${metric}`}
              className="min-w-0 space-y-2 border rounded-panel border-border bg-surface-elevated p-panel-sm">
              <h5 id={`${id}-${metric}`} className="text-style-label text-heading">
                {metricLabels[metric]} per run
              </h5>
              <ComparisonBars bars={bars} formatValue={formatAverage} />
              <p className="flex flex-wrap justify-between gap-x-2 border-t border-divider pt-2 text-style-caption tabular-nums">
                <span>Change from baseline</span>
                <span className="flex gap-1.5">
                  <strong className="font-semibold text-heading">{signedAverage.format(difference)}</strong>
                  <ChangeWord
                    metric={metric}
                    from={baseline.totals[metric] / baseline.totals.runs}
                    to={comparison.totals[metric] / comparison.totals.runs}
                  />
                </span>
              </p>
            </section>
          );
        })}
      </div>
    </section>
  );
}
