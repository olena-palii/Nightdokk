import type { DefinitionUsage } from './usageMetrics';

export const MIN_JUDGED_RUNS = 3;
export const OUTLIER_RATIO = 1.5;

export const spotlightMetrics = ['errors', 'reviewRejections', 'tokens'] as const;
export type SpotlightMetric = (typeof spotlightMetrics)[number];

export interface SpotlightEntry {
  name: string;
  runs: number;
  perRun: number;
}

export interface Spotlight {
  metric: SpotlightMetric;
  usual: number;
  ranked: readonly SpotlightEntry[];
  leader: SpotlightEntry | null;
  times: number | null;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const [low, high] = [sorted[middle - 1], sorted[middle]];
  if (high === undefined) return 0;
  return sorted.length % 2 === 0 && low !== undefined ? (low + high) / 2 : high;
}

export function judgedDefinitions(definitions: readonly DefinitionUsage[]): DefinitionUsage[] {
  return definitions.filter(({ totals }) => totals.runs >= MIN_JUDGED_RUNS);
}

export function spotlight(definitions: readonly DefinitionUsage[], metric: SpotlightMetric): Spotlight {
  const ranked = judgedDefinitions(definitions)
    .map(({ name, totals }) => ({ name, runs: totals.runs, perRun: totals[metric] / totals.runs }))
    .sort((a, b) => b.perRun - a.perRun || a.name.localeCompare(b.name));
  const usual = median(ranked.map((entry) => entry.perRun));
  const [top, next] = ranked;
  const alone = top !== undefined && top.perRun > 0 && top.perRun !== next?.perRun && top.perRun >= OUTLIER_RATIO * usual;
  return {
    metric,
    usual,
    ranked,
    leader: alone ? top : null,
    times: alone && usual > 0 ? top.perRun / usual : null,
  };
}
