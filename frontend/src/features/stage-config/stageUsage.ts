import { useMemo } from 'react';
import { reviewRejections, type Usage } from '@/domain/usage';
import { runStartDays, type HistoryEntry } from '@/domain/history';
import { type IssueRecord, type Run, type SkillInvocations, type StageId } from '@/domain/types';

import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useProjectsStore } from '@/store/projects';

function runWorkedInStage(run: Run, stageId: StageId): boolean {
  return !run.skippedStages.includes(stageId) && run.steps.some((step) => step.stage === stageId);
}

function versionForRun(day: string, index: number, total: number): number {
  if (day < '2026-12-12') return 1;
  if (total >= 2 && index < Math.floor(total / 2)) return 1;
  return 2;
}

function stepSkillStats(run: Run, stageId: StageId, skillInvocations: SkillInvocations) {
  const byStep = skillInvocations[run.id] ?? {};
  const matchingSteps = run.steps.filter((step) => step.stage === stageId);
  const invs = matchingSteps.flatMap((step) => byStep[step.id] ?? []);
  return {
    events: invs.reduce((sum, inv) => sum + inv.events, 0),
    errors: invs.reduce((sum, inv) => sum + inv.errors, 0),
  };
}

function stageMetricsForRun(run: Run, stageId: StageId, skillInvocations: SkillInvocations) {
  const matchingSteps = run.steps.filter((step) => step.stage === stageId);
  const skillStats = stepSkillStats(run, stageId, skillInvocations);
  return {
    tokens: matchingSteps.reduce((sum, step) => sum + step.tokens, 0),
    events: matchingSteps.reduce((sum, step) => sum + step.attempts, 0) + skillStats.events,
    errors: matchingSteps.filter((step) => step.state === 'failed').length + skillStats.errors,
  };
}

function buildStageUsage(input: {
  stageId: StageId;
  runs: readonly Run[];
  history: readonly HistoryEntry[];
  issues: readonly IssueRecord[];
  skillInvocations: SkillInvocations;
}): Usage[] {
  const { stageId, runs, history, issues, skillInvocations } = input;
  const startDay = runStartDays(history);

  const matching = runs.filter((run) => runWorkedInStage(run, stageId)).sort((a, b) => b.updatedMinAgo - a.updatedMinAgo);

  return matching.map((run, index) => {
    const day = startDay(run.id);
    const metrics = stageMetricsForRun(run, stageId, skillInvocations);
    return {
      runId: run.id,
      day,
      name: stageId,
      version: versionForRun(day, index, matching.length),
      ...metrics,
      reviewRejections: reviewRejections(run),
      issues: issues.filter((issue) => issue.runId === run.id),
    };
  });
}

export function useStageUsage(stageId: StageId | null): Usage[] {
  const { runs } = useRunsStore();
  const { history, skillInvocations } = useInsightsStore();
  const { issues } = useIssuesStore();
  const { isProjectVisible } = useProjectsStore();
  return useMemo(() => {
    if (!stageId) return [];
    const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
    return buildStageUsage({ stageId, runs: visibleRuns, history, issues, skillInvocations });
  }, [stageId, runs, history, issues, skillInvocations, isProjectVisible]);
}
