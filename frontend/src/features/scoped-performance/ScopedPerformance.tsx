import { useMemo, useState, type ReactNode } from 'react';
import { runStartDays, type HistoryEntry } from '@/domain/history';
import type { AgentTelemetry, IssueRecord, Run, RunStep, SkillInvocation, SkillInvocations } from '@/domain/types';
import { addUsage, reviewRejections, type Usage } from '@/domain/usage';

import { Tabs, type TabItem } from '@/ui';
import { scopeOptionFor, sortScopesInOrder, type ScopeOption } from '@/features/library-meta/scopeData';
import { useRunsStore } from '@/store/runs';
import { useInsightsStore } from '@/store/insights';
import { useIssuesStore } from '@/store/issues';
import { useProjectsStore } from '@/store/projects';

function stepMatchesScope(run: Run, step: RunStep, scope: ScopeOption): boolean {
  if (scope.kind === 'general') return true;
  if (scope.kind === 'session') return run.kind === 'job';
  if (scope.kind === 'stage') return step.stage === scope.stageId;
  return false;
}

function collectStepRows(
  rows: Usage[],
  meta: Pick<Usage, 'runId' | 'day' | 'reviewRejections' | 'issues'>,
  step: RunStep,
  used: { skills: readonly SkillInvocation[]; agentVersions: AgentTelemetry[string] | undefined },
) {
  if (step.agent) {
    const version = used.agentVersions?.[step.agent]?.[0];
    if (version !== undefined) {
      addUsage(rows, {
        ...meta,
        name: step.agent,
        version,
        tokens: step.tokens,
        events: step.attempts,
        errors: step.state === 'failed' ? 1 : 0,
      });
    }
  }
  for (const { name, version, tokens, events, errors } of used.skills) {
    addUsage(rows, { ...meta, name, version, tokens, events, errors });
  }
}

function buildScopedUsage(input: {
  scopeValue: string;
  runs: readonly Run[];
  skillInvocations: SkillInvocations;
  issues: readonly IssueRecord[];
  history: readonly HistoryEntry[];
  agentTelemetry: AgentTelemetry;
}): Usage[] {
  const scope = scopeOptionFor(input.scopeValue);
  const startDay = runStartDays(input.history);
  const rows: Usage[] = [];

  for (const run of input.runs) {
    const meta = {
      runId: run.id,
      day: startDay(run.id),
      reviewRejections: reviewRejections(run),
      issues: input.issues.filter((issue) => issue.runId === run.id),
    };
    const byStep = input.skillInvocations[run.id];
    for (const step of run.steps) {
      if (stepMatchesScope(run, step, scope)) {
        collectStepRows(rows, meta, step, { skills: byStep?.[step.id] ?? [], agentVersions: input.agentTelemetry[run.id] });
      }
    }
  }
  return rows;
}

export function ScopedPerformance({
  scopes,
  renderStatistics,
}: {
  scopes: readonly string[];
  renderStatistics: (scopedUsage?: Usage[]) => ReactNode;
}) {
  const { runs } = useRunsStore();
  const { skillInvocations, agentTelemetry, history } = useInsightsStore();
  const { issues } = useIssuesStore();
  const { isProjectVisible } = useProjectsStore();
  const [activeTab, setActiveTab] = useState<string>('overall');
  const validTab = activeTab === 'overall' || scopes.includes(activeTab) ? activeTab : 'overall';

  const scopedUsage = useMemo(() => {
    if (validTab === 'overall') return undefined;
    const visibleRuns = runs.filter((run) => isProjectVisible(run.projectId));
    return buildScopedUsage({ scopeValue: validTab, runs: visibleRuns, skillInvocations, agentTelemetry, issues, history });
  }, [validTab, runs, skillInvocations, agentTelemetry, issues, history, isProjectVisible]);

  const orderedScopes = useMemo(() => sortScopesInOrder(scopes), [scopes]);
  const tabs: TabItem<string>[] = [
    ...orderedScopes.map((value) => ({ id: value, label: scopeOptionFor(value).label })),
    { id: 'overall', label: 'All runs (overall)' },
  ];

  return (
    <div className="space-y-4">
      <Tabs label="Performance context" tabs={tabs} value={validTab} onChange={setActiveTab} />
      {renderStatistics(scopedUsage)}
    </div>
  );
}
