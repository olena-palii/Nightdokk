import type { Usage } from './usage';
import { formatAverage, formatRate, issueAssociations, uniqueRuns, type DefinitionUsage, type UsageTotals } from './usageMetrics';

export type SignalTone = 'good' | 'bad' | 'note';

export interface DefinitionSignal {
  tone: SignalTone;
  title: string;
  detail: string;
  issueTag?: string;
}

const SMALL_SAMPLE = 5;
const perRun = (totals: UsageTotals, metric: 'tokens' | 'errors' | 'reviewRejections') => totals[metric] / totals.runs;
const label = (version: number) => `v${String(version)}`;

function sentBackSignal(latest: DefinitionUsage['versions'][number], previous: DefinitionUsage['versions'][number]): DefinitionSignal[] {
  const now = perRun(latest.totals, 'reviewRejections');
  const before = perRun(previous.totals, 'reviewRejections');
  if (formatAverage(now) === formatAverage(before)) return [];
  return [
    {
      tone: now < before ? 'good' : 'bad',
      title: `${label(latest.version)} is sent back ${now < before ? 'less' : 'more'} often`,
      detail: `${formatAverage(now)} times per run against ${formatAverage(before)} on ${label(previous.version)}.`,
    },
  ];
}

function errorSignal(latest: DefinitionUsage['versions'][number], previous: DefinitionUsage['versions'][number]): DefinitionSignal[] {
  const now = perRun(latest.totals, 'errors');
  const before = perRun(previous.totals, 'errors');
  if (formatAverage(now) === formatAverage(before)) return [];
  return [
    {
      tone: now < before ? 'good' : 'bad',
      title: `${label(latest.version)} makes ${now < before ? 'fewer' : 'more'} errors`,
      detail: `${formatAverage(now)} per run against ${formatAverage(before)} on ${label(previous.version)}.`,
    },
  ];
}

function tokenSignal(latest: DefinitionUsage['versions'][number], previous: DefinitionUsage['versions'][number]): DefinitionSignal[] {
  const now = perRun(latest.totals, 'tokens');
  const before = perRun(previous.totals, 'tokens');
  const change = before === 0 ? 0 : (now - before) / before;
  if (Math.abs(change) < 0.1) return [];
  return [
    {
      tone: change < 0 ? 'good' : 'bad',
      title: `${label(latest.version)} costs ${String(Math.round(Math.abs(change) * 100))}% ${change < 0 ? 'fewer' : 'more'} tokens`,
      detail: `${Math.round(now).toLocaleString()} per run against ${Math.round(before).toLocaleString()} on ${label(previous.version)}.`,
    },
  ];
}

function issueSignal(name: string, usage: readonly Usage[]): DefinitionSignal[] {
  const included = new Set(usage.filter((row) => row.name === name).map((row) => row.runId));
  const worst = issueAssociations(uniqueRuns(usage), included)
    .filter(({ included: withIt, excluded }) => withIt.affected >= 2 && excluded.runs >= SMALL_SAMPLE && withIt.rate > excluded.rate)
    .sort((a, b) => b.included.rate - b.excluded.rate - (a.included.rate - a.excluded.rate))[0];
  if (!worst) return [];
  return [
    {
      tone: 'bad',
      title: `Runs with ${name} hit ${worst.tag} issues more often`,
      detail: `${formatRate(worst.included.rate)} of its runs (${String(worst.included.affected)} of ${String(worst.included.runs)}) against ${formatRate(worst.excluded.rate)} of the others.`,
      issueTag: worst.tag,
    },
  ];
}

export function definitionSignals(definition: DefinitionUsage, usage: readonly Usage[]): DefinitionSignal[] {
  const [latest, previous] = definition.versions;
  if (!latest) return [];
  const versionSignals = previous
    ? [...sentBackSignal(latest, previous), ...errorSignal(latest, previous), ...tokenSignal(latest, previous)]
    : [];
  const sample: DefinitionSignal[] =
    latest.totals.runs < SMALL_SAMPLE
      ? [
          {
            tone: 'note',
            title: `Only ${String(latest.totals.runs)} ${latest.totals.runs === 1 ? 'run' : 'runs'} on ${label(latest.version)}`,
            detail: `Treat every difference as a hint until it has ${String(SMALL_SAMPLE)} runs or more.`,
          },
        ]
      : [];
  return [...versionSignals, ...issueSignal(definition.name, [...usage]), ...sample];
}

export function signalVerdict(signals: readonly DefinitionSignal[]): { tone: SignalTone; text: string } {
  const good = signals.filter((signal) => signal.tone === 'good').length;
  const bad = signals.filter((signal) => signal.tone === 'bad').length;
  if (good + bad === 0)
    return { tone: 'note', text: 'Nothing stands out. The versions behave the same and no issue tag follows this definition.' };
  if (bad === 0) return { tone: 'good', text: 'The latest version is doing better. Nothing here needs you.' };
  if (good === 0) return { tone: 'bad', text: `${String(bad)} ${bad === 1 ? 'thing needs' : 'things need'} a look.` };
  return { tone: 'note', text: `A trade: ${String(good)} better, ${String(bad)} worse. Decide whether the gain is worth the cost.` };
}
