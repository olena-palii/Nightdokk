import { runAverages, type RunAverages } from '@/domain/usage';
import { effortLabel, effortLevels } from '@/domain/effort';
import { modelName, runProvider, type ExperimentRecord, type Run } from '@/domain/types';
import { EMPTY_COHORT_FILTER, type CohortFilter } from '@/features/cohort-filter/cohortTypes';

export interface DiscoveryFinding {
  id: string;
  kind: 'cluster' | 'positive' | 'regression' | 'neutral';
  title: string;
  detail: string;
  confidence: 'high' | 'medium' | 'low' | null;
  compare?: { a: CohortFilter; b: CohortFilter };
}

const MAX_EXPERIMENT_FINDINGS = 4;
const HIGH_CONFIDENCE_RUNS = 20;
const MEDIUM_CONFIDENCE_RUNS = 8;

function sampleConfidence(a: RunAverages, b: RunAverages): 'high' | 'medium' | 'low' {
  const smaller = Math.min(a.count, b.count);
  if (smaller >= HIGH_CONFIDENCE_RUNS) return 'high';
  return smaller >= MEDIUM_CONFIDENCE_RUNS ? 'medium' : 'low';
}

function providerClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const claude = runAverages(runs.filter((r) => runProvider(r) === 'claude'));
  const codex = runAverages(runs.filter((r) => runProvider(r) === 'codex'));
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
      confidence: sampleConfidence(claude, codex),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, provider: 'claude' },
        b: { ...EMPTY_COHORT_FILTER, provider: 'codex' },
      },
    },
  ];
}

const MIN_EFFORT_RUNS = 2;

function byVersion(runs: readonly Run[]): Map<string, Run[]> {
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    const key = `${run.model}@${run.modelVersion ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  return groups;
}

function effortClusterFindings(runs: readonly Run[]): DiscoveryFinding[] {
  const findings: DiscoveryFinding[] = [];
  for (const [key, modelRuns] of byVersion(runs)) {
    const levels = effortLevels.filter((effort) => modelRuns.filter((run) => run.effort === effort).length >= MIN_EFFORT_RUNS);
    const low = levels[0];
    const high = levels[levels.length - 1];
    if (low === undefined || high === undefined || low === high) continue;
    const lowStats = runAverages(modelRuns.filter((run) => run.effort === low));
    const highStats = runAverages(modelRuns.filter((run) => run.effort === high));
    if (lowStats.avgTokens === highStats.avgTokens) continue;
    const { model, modelVersion } = modelRuns[0] as Run;
    const name = modelName(model, modelVersion);
    const pct = Math.round((Math.abs(highStats.avgTokens - lowStats.avgTokens) / Math.max(1, lowStats.avgTokens)) * 100);
    findings.push({
      id: `cluster-effort-${key}`,
      kind: 'cluster',
      title: `${name} at ${effortLabel(high)} uses ~${String(pct)}% ${highStats.avgTokens > lowStats.avgTokens ? 'more' : 'fewer'} tokens than at ${effortLabel(low)}`,
      detail: `${effortLabel(low)} (${String(lowStats.count)} runs, ${String(Math.round(lowStats.avgTokens / 1000))}k avg, ${String(lowStats.completionRate)}% done) vs ${effortLabel(high)} (${String(highStats.count)} runs, ${String(Math.round(highStats.avgTokens / 1000))}k avg, ${String(highStats.completionRate)}% done).`,
      confidence: sampleConfidence(lowStats, highStats),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, model, modelVersion: modelVersion ?? 'all', effort: low },
        b: { ...EMPTY_COHORT_FILTER, model, modelVersion: modelVersion ?? 'all', effort: high },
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
    const [faster, steadier] = speed > 0 ? ['Orchestrators', 'Jobs'] : ['Jobs', 'Orchestrators'];
    return `${faster} are faster, but ${steadier} complete more often (speed vs completion trade-off)`;
  }
  const leader = speed + completion > 0 ? 'Orchestrators' : 'Jobs';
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
      detail: `Orchestrators (${String(orch.count)} runs, ${String(orch.completionRate)}% done, ${String(orch.avgMinutes)}m avg) vs Jobs (${String(jobs.count)} runs, ${String(jobs.completionRate)}% done, ${String(jobs.avgMinutes)}m avg).`,
      confidence: sampleConfidence(orch, jobs),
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
      confidence: sampleConfidence(best.summary, worst.summary),
      compare: {
        a: { ...EMPTY_COHORT_FILTER, kind: 'orchestrator', workflow: best.name },
        b: { ...EMPTY_COHORT_FILTER, kind: 'orchestrator', workflow: worst.name },
      },
    },
  ];
}

function experimentFindings(experiments: readonly ExperimentRecord[]): DiscoveryFinding[] {
  return experiments.slice(0, MAX_EXPERIMENT_FINDINGS).map((exp) => {
    const started = `${exp.status === 'scheduled' ? 'Starts' : 'Started'} ${exp.startAt.slice(0, 10)}. See its report for the before and after numbers.`;
    if (exp.status === 'success') {
      return { id: `exp-${exp.id}`, kind: 'positive', title: `Marked successful: ${exp.title}`, detail: started, confidence: null };
    }
    if (exp.status === 'failed') {
      return { id: `exp-${exp.id}`, kind: 'regression', title: `Marked failed: ${exp.title}`, detail: started, confidence: null };
    }
    return {
      id: `exp-${exp.id}`,
      kind: 'neutral',
      title: `No outcome yet (${exp.status}): ${exp.title}`,
      detail: started,
      confidence: null,
    };
  });
}

export function runDiscoveryAnalysis(runs: readonly Run[], experiments: readonly ExperimentRecord[]): DiscoveryFinding[] {
  return [
    ...providerClusterFindings(runs),
    ...effortClusterFindings(runs),
    ...runTypeClusterFindings(runs),
    ...workflowClusterFindings(runs),
    ...experimentFindings(experiments),
  ];
}
