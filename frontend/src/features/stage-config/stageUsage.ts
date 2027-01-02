import { useMemo } from 'react';
import { reviewRejections, type Usage } from '@/domain/usage';
import { runStartDays, type HistoryEntry } from '@/domain/history';
import { type IssueRecord, type Run, type SkillInvocations, type StageId } from '@/domain/types';

import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useProjectsStore } from '@/store/projects';

export interface UsageTarget {
  stage: StageId;
  name: string;
  reviewer?: string;
}

function stepsOf(run: Run, { stage, reviewer }: UsageTarget) {
  return run.steps.filter((step) => step.stage === stage && (reviewer === undefined || step.reviewer === reviewer));
}

function runWorkedIn(run: Run, target: UsageTarget): boolean {
  return !run.skippedStages.includes(target.stage) && stepsOf(run, target).length > 0;
}

function versionForRun(day: string, index: number, total: number): number {
  if (day < '2026-12-12') return 1;
  if (total >= 2 && index < Math.floor(total / 2)) return 1;
  return 2;
}

function stepSkillStats(run: Run, target: UsageTarget, skillInvocations: SkillInvocations) {
  const byStep = skillInvocations[run.id] ?? {};
  const matchingSteps = stepsOf(run, target);
  const invs = matchingSteps.flatMap((step) => byStep[step.id] ?? []);
  return {
    events: invs.reduce((sum, inv) => sum + inv.events, 0),
    errors: invs.reduce((sum, inv) => sum + inv.errors, 0),
  };
}

function stageMetricsForRun(run: Run, target: UsageTarget, skillInvocations: SkillInvocations) {
  const matchingSteps = stepsOf(run, target);
  const skillStats = stepSkillStats(run, target, skillInvocations);
  return {
    tokens: matchingSteps.reduce((sum, step) => sum + step.tokens, 0),
    events: matchingSteps.reduce((sum, step) => sum + step.attempts, 0) + skillStats.events,
    errors: matchingSteps.filter((step) => step.state === 'failed').length + skillStats.errors,
  };
}

function buildStageUsage(input: {
  target: UsageTarget;
  runs: readonly Run[];
  history: readonly HistoryEntry[];
  issues: readonly IssueRecord[];
  skillInvocations: SkillInvocations;
}): Usage[] {
  const { target, runs, history, issues, skillInvocations } = input;
  const startDay = runStartDays(history);

  const matching = runs.filter((run) => runWorkedIn(run, target)).sort((a, b) => b.updatedMinAgo - a.updatedMinAgo);

  return matching.map((run, index) => {
    const day = startDay(run.id);
    const metrics = stageMetricsForRun(run, target, skillInvocations);
    return {
      runId: run.id,
      day,
      name: target.name,
      version: versionForRun(day, index, matching.length),
      ...metrics,
      reviewRejections: reviewRejections(run),
      issues: issues.filter((issue) => issue.runId === run.id),
    };
  });
}

export function useStageUsage(target: UsageTarget | null): Usage[] {
  const { stage, name, reviewer } = target ?? {};
  const { runs } = useRunsStore();
  const { history, skillInvocations } = useInsightsStore();
  const { issues } = useIssuesStore();
  const { isProjectVisible } = useProjectsStore();
  return useMemo(() => {
    if (!stage || !name) return [];
    const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
    return buildStageUsage({ target: { stage, name, reviewer }, runs: visibleRuns, history, issues, skillInvocations });
  }, [stage, name, reviewer, runs, history, issues, skillInvocations, isProjectVisible]);
}
