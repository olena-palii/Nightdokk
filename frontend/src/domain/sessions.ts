import { hasWorktree, runSource, type RunSourceFilter } from './format';
import type { SessionTab } from './route';
import { canCancelRun } from './runState';
import type { Run } from './types';

export type SessionKind = Exclude<RunSourceFilter, 'manager'> | 'orchestrator';

export function isDirectSession(run: Run): boolean {
  return run.kind === 'job' && !run.agentOf && runSource(run) === 'working';
}

export function sessionKind(run: Run): SessionKind | null {
  if (run.agentOf) return 'orchestrator';
  const source = runSource(run);
  if (source === 'manager') return null;
  return source === 'working' && !isDirectSession(run) ? null : source;
}

export function sessionTab(run: Run): SessionTab | null {
  if (run.archived) return 'archived';
  if (run.agentOf) return 'active';
  if (run.worktreeRemoved) return run.status.state === 'queued' ? null : 'archived';
  return hasWorktree(run) || run.kind === 'job' ? 'active' : null;
}

export function takesCommands(run: Run): boolean {
  return !run.agentOf && !run.archived && (run.origin ?? 'nightdokk') === 'nightdokk';
}

export function canWrite(run: Run): boolean {
  return takesCommands(run) && (isDirectSession(run) || canCancelRun(run));
}

export function stopsOnArchive({ status }: Run): boolean {
  return status.state === 'running' || status.state === 'provisioning' || status.state === 'queued';
}

export function wakesOnMessage(run: Run): boolean {
  return isDirectSession(run) && canWrite(run) && !stopsOnArchive(run);
}

export function canArchive(run: Run): boolean {
  return isDirectSession(run) && !run.archived;
}
