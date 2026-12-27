import { isFinishedRun } from './groupComparison';
import { STEP_STAGE } from './stages';
import { stageIds, type Run, type StageId } from './types';

export interface RoleStarts {
  role: StageId;
  runs: number;
  starts: number;
}

const WORK_ROLES = stageIds.filter((stage) => STEP_STAGE[stage] === 'work');

export function roleStarts(runs: readonly Run[]): RoleStarts[] {
  const finished = runs.filter(isFinishedRun);
  return WORK_ROLES.map((role) => {
    const perRun = finished.map((run) => run.steps.filter((step) => step.stage === role).reduce((sum, step) => sum + step.attempts, 0));
    return { role, runs: perRun.filter((starts) => starts > 0).length, starts: perRun.reduce((sum, starts) => sum + starts, 0) };
  });
}
