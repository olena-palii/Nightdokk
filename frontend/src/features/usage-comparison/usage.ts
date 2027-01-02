import { useMemo } from 'react';
import type { HistoryEntry } from '@/domain/history';
import type { AgentTelemetry, IssueRecord, Run, SkillInvocations } from '@/domain/types';
import { addUsage, reviewRejections, type Usage } from '@/domain/usage';

import { skills } from '@/features/definition-texts/definitions';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';

export const skillNames = Object.keys(skills);

type Sample = Pick<Usage, 'version' | 'tokens' | 'events' | 'errors'>;

function rejectionsByRun(history: readonly HistoryEntry[], runs: readonly Run[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entry of history) {
    if (entry.reviewRejections) {
      counts.set(entry.runId, (counts.get(entry.runId) ?? 0) + entry.reviewRejections);
    }
  }
  for (const run of runs) {
    counts.set(run.id, reviewRejections(run));
  }
  return counts;
}

function buildUsage(input: {
  history: readonly HistoryEntry[];
  invocations: SkillInvocations;
  telemetry: AgentTelemetry;
  issues: readonly IssueRecord[];
  runs: readonly Run[];
}): Usage[] {
  const { history, invocations, telemetry, issues, runs } = input;
  const rejections = rejectionsByRun(history, runs);
  const records: Usage[] = [];
  for (const { runId, date, contributions } of history) {
    const first = !records.some((row) => row.runId === runId);
    const reviewRejections = rejections.get(runId) ?? 0;
    const add = (name: string, { version, tokens, events, errors }: Sample) =>
      addUsage(records, { runId, day: date, name, version, tokens, events, errors, reviewRejections, issues: [] });
    for (const { agent, tokens } of contributions) {
      const sample = telemetry[runId]?.[agent];
      if (!sample) throw new Error(`Missing telemetry for ${runId} / ${agent}`);
      const [version, events, errors] = sample;
      add(agent, { version, tokens, events, errors });
    }
    if (first)
      for (const item of Object.values(invocations[runId] ?? {}).flat()) {
        add(item.name, item);
      }
  }
  return records.map((row) => ({
    ...row,
    issues: issues.filter((issue) => issue.runId === row.runId),
  }));
}

export function useUsage(): Usage[] {
  const { history, skillInvocations, agentTelemetry } = useInsightsStore();
  const { issues } = useIssuesStore();
  const { runs } = useRunsStore();
  return useMemo(
    () => buildUsage({ history, invocations: skillInvocations, telemetry: agentTelemetry, issues, runs }),
    [history, skillInvocations, agentTelemetry, issues, runs],
  );
}
