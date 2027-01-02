import { runAverages, type RunAverages } from '@/domain/usage';
import { count } from '@/domain/usageMetrics';
import { effortLabel, effortLevels, type EffortLevel } from '@/domain/effort';
import { modelName, type ExperimentRecord, type ModelRecord, type Run } from '@/domain/types';
import { filterCohort } from '@/features/cohort-filter/filterCohort';
import { fittingPart, modelWork } from '@/domain/modelWork';
import { EMPTY_COHORT_FILTER, type CohortFilter } from '@/features/cohort-filter/cohortTypes';

export interface DiscoveryFinding {
  id: string;
  kind: 'cluster' | 'positive' | 'regression';
  title: string;
  detail: string;
  confidence: 'high' | 'medium' | 'low';
  compare?: { a: CohortFilter; b: CohortFilter };
}

const MAX_EXPERIMENT_FINDINGS = 4;
const HIGH_CONFIDENCE_RUNS = 20;
const MEDIUM_CONFIDENCE_RUNS = 8;

function sampleConfidence(a: number, b: number): 'high' | 'medium' | 'low' {
  const smaller = Math.min(a, b);
  if (smaller >= HIGH_CONFIDENCE_RUNS) return 'high';
  return smaller >= MEDIUM_CONFIDENCE_RUNS ? 'medium' : 'low';
}

function chosenAverages(runs: readonly Run[], filter: CohortFilter): RunAverages {
  const chosen = filterCohort(runs, filter);
  return runAverages(
    chosen,
    chosen.map((run) => fittingPart(run, filter)),
  );
}

function providerClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const claude = chosenAverages(runs, { ...EMPTY_COHORT_FILTER, provider: 'claude' });
  const codex = chosenAverages(runs, { ...EMPTY_COHORT_FILTER, provider: 'codex' });
  if (claude.count === 0 || codex.count === 0) return [];
  const tokenDiff = claude.avgTokens - codex.avgTokens;
  if (tokenDiff === 0) return [];
  const [leaner, leanerStats, otherStats] = tokenDiff > 0 ? (['Codex', codex, claude] as const) : (['Claude', claude, codex] as const);
  const pct = Math.round((Math.abs(tokenDiff) / Math.max(1, otherStats.avgTokens)) * 100);
  const mixed = leanerStats.avgRounds > otherStats.avgRounds;
  return [
    {
      id: 'cluster-provider-tokens',
      kind: mixed ? 'cluster' : 'positive',
      title: mixed
        ? `${leaner} uses ~${String(pct)}% fewer tokens, but needs more rounds (mixed trade-off)`
        : `${leaner} uses ~${String(pct)}% fewer tokens with fewer or equal rounds`,
      detail: `Claude (${String(claude.count)} runs, ${String(Math.round(claude.avgTokens / 1000))}k avg, ${String(claude.avgRounds)} rounds) vs Codex (${String(codex.count)} runs, ${String(Math.round(codex.avgTokens / 1000))}k avg, ${String(codex.avgRounds)} rounds).`,
      confidence: sampleConfidence(claude.count, codex.count),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, provider: 'claude' },
        b: { ...EMPTY_COHORT_FILTER, provider: 'codex' },
      },
    },
  ];
}

const MIN_EFFORT_RUNS = 2;

function modelVersions(runs: readonly Run[]): Map<string, ModelRecord> {
  return new Map(runs.flatMap(modelWork).map((work) => [`${work.model}@${work.modelVersion ?? ''}`, work]));
}

function effortClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const findings: DiscoveryFinding[] = [];
  for (const [key, { model, modelVersion }] of modelVersions(runs)) {
    if (modelVersion === null) continue;
    const choice = { ...EMPTY_COHORT_FILTER, model, modelVersion };
    const atEffort = (effort: EffortLevel) => filterCohort(runs, { ...choice, effort });
    const levels = effortLevels.filter((effort) => atEffort(effort).length >= MIN_EFFORT_RUNS);
    const low = levels[0];
    const high = levels[levels.length - 1];
    if (low === undefined || high === undefined || low === high) continue;
    const lowStats = chosenAverages(runs, { ...choice, effort: low });
    const highStats = chosenAverages(runs, { ...choice, effort: high });
    if (lowStats.avgTokens === highStats.avgTokens) continue;
    const name = modelName(model, modelVersion);
    const pct = Math.round((Math.abs(highStats.avgTokens - lowStats.avgTokens) / Math.max(1, lowStats.avgTokens)) * 100);
    findings.push({
      id: `cluster-effort-${key}`,
      kind: 'cluster',
      title: `${name} at ${effortLabel(high)} uses ~${String(pct)}% ${highStats.avgTokens > lowStats.avgTokens ? 'more' : 'fewer'} tokens than at ${effortLabel(low)}`,
      detail: `${effortLabel(low)} (${String(lowStats.count)} runs, ${String(Math.round(lowStats.avgTokens / 1000))}k avg, ${String(lowStats.completionRate)}% done) vs ${effortLabel(high)} (${String(highStats.count)} runs, ${String(Math.round(highStats.avgTokens / 1000))}k avg, ${String(highStats.completionRate)}% done).`,
      confidence: sampleConfidence(lowStats.count, highStats.count),
      compare: {
        a: { ...choice, effort: low },
        b: { ...choice, effort: high },
      },
    });
  }
  return findings;
}

function runTypeTitle(orch: RunAverages, jobs: RunAverages): string | null {
  const speed = Math.sign(jobs.avgMinutes - orch.avgMinutes);
  const completion = Math.sign(orch.completionRate - jobs.completionRate);
  if (speed === 0 && completion === 0) return null;
  if (speed !== 0 && completion !== 0 && speed !== completion) {
    const [faster, steadier] = speed > 0 ? ['Runs', 'Jobs'] : ['Jobs', 'Runs'];
    return `${faster} are faster, but ${steadier} complete more often (speed vs completion trade-off)`;
  }
  const leader = speed + completion > 0 ? 'Runs' : 'Jobs';
  if (speed === 0) return `${leader} complete more often at the same speed`;
  return completion === 0 ? `${leader} are faster at the same completion rate` : `${leader} are faster and complete more often`;
}

function runTypeClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const orch = runAverages(runs.filter((r) => r.kind === 'orchestrator'));
  const jobs = runAverages(runs.filter((r) => r.kind === 'job'));
  if (orch.count === 0 || jobs.count === 0) return [];
  const title = runTypeTitle(orch, jobs);
  if (title === null) return [];
  return [
    {
      id: 'cluster-run-kind',
      kind: 'cluster',
      title,
      detail: `Runs (${String(orch.count)}, ${String(orch.completionRate)}% done, ${String(orch.avgMinutes)}m avg) vs Jobs (${String(jobs.count)}, ${String(jobs.completionRate)}% done, ${String(jobs.avgMinutes)}m avg).`,
      confidence: sampleConfidence(orch.count, jobs.count),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, kind: 'orchestrator' },
        b: { ...EMPTY_COHORT_FILTER, kind: 'job' },
      },
    },
  ];
}

function workflowClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const byWorkflow = new Map<string, Run[]>();
  for (const run of runs) {
    if (!run.workflow) continue;
    const list = byWorkflow.get(run.workflow) ?? [];
    list.push(run);
    byWorkflow.set(run.workflow, list);
  }
  const ranked = [...byWorkflow.entries()]
    .filter(([, list]) => list.length >= 2)
    .map(([name, list]) => ({ name, summary: runAverages(list) }))
    .sort((a, b) => a.summary.avgRounds - b.summary.avgRounds);

  if (ranked.length < 2) return [];
  const best = ranked[0];
  const worst = ranked[ranked.length - 1];
  if (!best || !worst || best.summary.avgRounds === worst.summary.avgRounds) return [];
  return [
    {
      id: 'cluster-workflow-rounds',
      kind: 'cluster',
      title: `${best.name} converges faster than ${worst.name}`,
      detail: `${String(best.summary.avgRounds)} avg rounds (${String(best.summary.count)} runs) vs ${String(worst.summary.avgRounds)} avg rounds (${String(worst.summary.count)} runs).`,
      confidence: sampleConfidence(best.summary.count, worst.summary.count),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, kind: 'orchestrator', workflow: best.name },
        b: { ...EMPTY_COHORT_FILTER, kind: 'orchestrator', workflow: worst.name },
      },
    },
  ];
}

export interface MeasuredExperiment {
  exp: ExperimentRecord;
  runsBefore: number;
  runsAfter: number;
}

function experimentFinding({ exp: { id, title, status, startAt }, runsBefore, runsAfter }: MeasuredExperiment): DiscoveryFinding[] {
  const shared = {
    id: `exp-${id}`,
    detail: `Started ${startAt.slice(0, 10)}, with ${count(runsBefore, 'run')} before and ${String(runsAfter)} after.`,
    confidence: sampleConfidence(runsBefore, runsAfter),
  };
  if (status === 'success') return [{ ...shared, kind: 'positive', title: `Marked successful: ${title}` }];
  if (status === 'failed') return [{ ...shared, kind: 'regression', title: `Marked failed: ${title}` }];
  return [];
}

export function runDiscoveryAnalysis(runs: readonly Run[], experiments: readonly MeasuredExperiment[]): DiscoveryFinding[] {
  return [
    ...providerClusterFindings(runs),
    ...effortClusterFindings(runs),
    ...runTypeClusterFindings(runs),
    ...workflowClusterFindings(runs),
    ...experiments.flatMap(experimentFinding).slice(0, MAX_EXPERIMENT_FINDINGS),
  ];
}
