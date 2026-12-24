import { useMemo } from 'react';
import { runTotals } from '@/domain/format';
import { reviewRejections, type Usage } from '@/domain/usage';
import { runStartDays, type HistoryEntry } from '@/domain/history';
import { type AgentTelemetry, type IssueRecord, type Run, type SkillInvocations, type StageId } from '@/domain/types';

import type { StageConfigId } from './stageData';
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

function stepSkillStats(run: Run, stageId: StageId | null, skillInvocations: SkillInvocations) {
  const byStep = skillInvocations[run.id] ?? {};
  const matchingSteps = stageId ? run.steps.filter((step) => step.stage === stageId) : run.steps;
  const invs = matchingSteps.flatMap((step) => byStep[step.id] ?? []);
  return {
    events: invs.reduce((sum, inv) => sum + inv.events, 0),
    errors: invs.reduce((sum, inv) => sum + inv.errors, 0),
  };
}

function runTelemetryStats(run: Run, agentTelemetry: AgentTelemetry) {
  const entries = Object.values(agentTelemetry[run.id] ?? {});
  return {
    events: entries.reduce((sum, [, events]) => sum + events, 0),
    errors: entries.reduce((sum, [, , errors]) => sum + errors, 0),
  };
}

function runMatchesStage(run: Run, stageId: StageConfigId): boolean {
  if (stageId === 'orchestrator') return run.kind === 'orchestrator';
  return runWorkedInStage(run, stageId);
}

function stageMetricsForRun(run: Run, stageId: StageConfigId, skillInvocations: SkillInvocations, agentTelemetry: AgentTelemetry) {
  const isOrch = stageId === 'orchestrator';
  const matchingSteps = isOrch ? run.steps : run.steps.filter((step) => step.stage === stageId);
  const tokens = isOrch && matchingSteps.length === 0 ? runTotals(run).tokens : matchingSteps.reduce((sum, step) => sum + step.tokens, 0);
  const skillStats = stepSkillStats(run, isOrch ? null : stageId, skillInvocations);
  const agentStats = isOrch
    ? runTelemetryStats(run, agentTelemetry)
    : {
        events: matchingSteps.reduce((sum, step) => sum + step.attempts, 0),
        errors: matchingSteps.filter((step) => step.state === 'failed').length,
      };
  return {
    tokens,
    events: agentStats.events + skillStats.events,
    errors: agentStats.errors + skillStats.errors,
  };
}

function buildStageUsage(input: {
  stageId: StageConfigId;
  runs: readonly Run[];
  history: readonly HistoryEntry[];
  issues: readonly IssueRecord[];
  skillInvocations: SkillInvocations;
  agentTelemetry: AgentTelemetry;
}): Usage[] {
  const { stageId, runs, history, issues, skillInvocations, agentTelemetry } = input;
  const startDay = runStartDays(history);

  const matching = runs.filter((run) => runMatchesStage(run, stageId)).sort((a, b) => b.updatedMinAgo - a.updatedMinAgo);

  return matching.map((run, index) => {
    const day = startDay(run.id);
    const metrics = stageMetricsForRun(run, stageId, skillInvocations, agentTelemetry);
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

export function useStageUsage(stageId: StageConfigId | null): Usage[] {
  const { runs } = useRunsStore();
  const { history, skillInvocations, agentTelemetry } = useInsightsStore();
  const { issues } = useIssuesStore();
  const { isProjectVisible } = useProjectsStore();
  return useMemo(() => {
    if (!stageId) return [];
    const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
    return buildStageUsage({ stageId, runs: visibleRuns, history, issues, skillInvocations, agentTelemetry });
  }, [stageId, runs, history, issues, skillInvocations, agentTelemetry, isProjectVisible]);
}
