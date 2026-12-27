import { RoleStarts } from '@/features/role-starts/RoleStarts';
import { ProfileCards } from '@/features/profile-cards/ProfileCards';
import { GateRoad } from '@/features/gate-road/GateRoad';
import { StageSpend } from '@/features/stage-spend/StageSpend';
import { RunPath } from '@/features/run-path/RunPath';
import { WeekTrend } from '@/features/week-trend/WeekTrend';
import { runCounts, workingRuns } from '@/domain/runCounts';
import { count } from '@/domain/usageMetrics';
import { EmptyState, Panel } from '@/ui';
import { useRunsStore } from '@/store/runs';
import { useProjectsStore } from '@/store/projects';

export function EfficiencyDigest() {
  const { runs } = useRunsStore();
  const { isProjectVisible } = useProjectsStore();
  const visibleRuns = workingRuns(runs.filter((run) => isProjectVisible(run.projectId)));

  if (visibleRuns.length === 0) {
    return (
      <Panel>
        <EmptyState>No runs in the selected projects yet.</EmptyState>
      </Panel>
    );
  }

  const counts = runCounts(visibleRuns);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <p className="text-style-caption">
        {count(counts.working, 'run')}, {String(counts.finished)} of them finished in the selected projects.
      </p>
      <WeekTrend runs={visibleRuns} />
      <ProfileCards runs={visibleRuns} />
      <RoleStarts runs={visibleRuns} />
      <StageSpend runs={visibleRuns} />
      <RunPath runs={visibleRuns} />
      <GateRoad runs={visibleRuns} />
    </div>
  );
}
