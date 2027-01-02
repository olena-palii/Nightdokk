import { KeepChecking } from '../app/connectionWatch.ts';
import { KeepAwake } from '../app/keepAwake.ts';
import { LimitReader } from '../app/limitReader.ts';
import { NodeLoop } from '../app/nodeLoop.ts';
import { Retention } from '../app/retention.ts';
import type { DailyBackups } from '../database/backups.ts';
import type { Database } from '../database/database.ts';
import type { SqliteRetentionRepository } from '../database/retention.ts';
import { SqliteResourceUsageRepository } from '../features/resource-usage/repository.ts';
import { LocalChecks } from '../features/local-checks/localChecks.ts';
import { ResourceUsage } from '../features/resource-usage/resourceUsage.ts';
import type { JoinedRuns } from './runs.ts';
import type { JoinedSessions, SessionNeeds } from './sessions.ts';

interface JobNeeds extends Pick<SessionNeeds, 'records' | 'executors' | 'nodeId' | 'providers' | 'image' | 'clock' | 'spawn' | 'log'> {
  readonly database: Database;
  readonly repository: SqliteRetentionRepository;
  readonly backups: DailyBackups;
  readonly joined: JoinedSessions;
  readonly runs: JoinedRuns;
  readonly holdAwake: (isAwake: boolean) => void;
}

export function joinJobs(needs: JobNeeds) {
  const { records, executors, nodeId, providers, image, clock, spawn, log, database, repository, backups, joined, runs, holdAwake } = needs;
  const { sessions, limits } = records;
  const { nodes, scheduler, fetches, waitingActions, cleanup, connections, archive } = joined;
  const retention = new Retention({ repository, backups, sessions, branches: fetches, logs: archive, executors, clock, log });
  const moveRuns = (node: string): Promise<void> => runs.queue.tick(node, () => runs.moves.moveAll(node));
  const localChecks = new LocalChecks({
    repository: runs.checks,
    executors,
    nodeId,
    image,
    starts: joined.starts,
    agentStarts: joined.agentStarts,
    inUse: joined.inUse,
    logs: runs.checkLogs,
    clock,
    spawn,
    log,
  });
  const loop = new NodeLoop({ nodeId, nodes, scheduler, retention, fetches, moveRuns, localChecks, waitingActions, cleanup, clock, log });
  const keepAwake = new KeepAwake({ sessions, states: nodes, nodeId, hold: holdAwake, log });
  const keepChecking = new KeepChecking({ sessions, connections, log });
  const limitReader = new LimitReader({ sessions, limits, executors, nodeId, providers, image, clock, spawn, log });
  const resourceUsage = new ResourceUsage({
    repository: new SqliteResourceUsageRepository(database),
    executors,
    nodeId,
    isWorking: () => sessions.hasWorkingSession() && !nodes.isDown(nodeId),
    log,
  });
  return { loop, beside: { keepAwake, keepChecking, limitReader, resourceUsage } };
}
