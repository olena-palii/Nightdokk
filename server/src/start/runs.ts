import path from 'node:path';
import { CheckLogFiles } from '../app/checkLogs.ts';
import { QueueGate } from '../app/queueGate.ts';
import { RunDecisions } from '../app/runDecisions.ts';
import { RunLaunches } from '../app/runLaunches.ts';
import { MoveFactsReader } from '../app/runMoveFacts.ts';
import { RunMoves } from '../app/runMoves.ts';
import { RunQueue } from '../app/runQueue.ts';
import { RunRemarks } from '../app/runRemarks.ts';
import { RunReturns } from '../app/runReturns.ts';
import { RunService } from '../app/runService.ts';
import { RunStarter } from '../app/runStarts.ts';
import { RunStates } from '../app/runStates.ts';
import type { RunActions, RunPullRequestsPort, RunSources } from '../app/runs.ts';
import { Locks } from '../core/lock.ts';
import type { Database } from '../database/database.ts';
import { SqliteRunRepository } from '../database/runs.ts';
import { SqliteCheckRepository } from '../features/local-checks/repository.ts';
import type { JoinedSessions, SessionNeeds } from './sessions.ts';

interface RunNeeds extends Pick<SessionNeeds, 'records' | 'executors' | 'nodeId' | 'clock' | 'image' | 'data' | 'log'> {
  readonly database: Database;
  readonly home: string;
  readonly joined: JoinedSessions;
  readonly pullRequests: RunPullRequestsPort;
  readonly sources: RunSources;
}

export function joinRuns(needs: RunNeeds) {
  const { database, home, joined, pullRequests, sources, records, executors, nodeId, clock, image, data, log } = needs;
  const { runs, snapshots, projects } = records;
  const { forRuns: sessions, nodes, signIns, starts, serverDisk } = joined;
  const turns = new Locks('other');
  const checkLogs = new CheckLogFiles(path.join(data, 'check-logs'));
  const checks = new SqliteCheckRepository(database, home);
  const states = new RunStates({ runs, sessions, pullRequests, clock });
  const gate = new QueueGate({ ...records, executors, serverDisk, signIns, clock, image });
  const launches = new RunLaunches({ runs, projects, sessions, sources, states, clock });
  const queue = new RunQueue({ runs, snapshots, projects, executors, nodes, starts, turns, gate, states, launches, clock });
  const facts = new MoveFactsReader({ runs, snapshots, sessions, pullRequests, localChecks: checks });
  const remarks = new RunRemarks({ runs, checkLogs, pullRequests });
  const returns = new RunReturns({ runs, snapshots, sessions, pullRequests, remarks, launches, states, clock });
  const moves = new RunMoves({ runs, snapshots, executors, pullRequests, signIns, facts, returns, launches, states, log });
  const decisions = new RunDecisions({ runs, turns, starts, nodes, pullRequests, moves, states });
  const starter = new RunStarter({ queue, runs, projects, home, nodeId });
  const actions: RunActions = {
    start: (task, tags, key) => starter.start(task, tags, key),
    approve: (runId, sessionId) => decisions.approve(runId, sessionId),
    cancel: (runId) => decisions.cancel(runId),
    queueHolds: (node) => queue.queueHolds(node),
    heldRuns: (node) => queue.heldRuns(node),
  };
  const service = new RunService({ ...records, runs: new SqliteRunRepository(database), nodes, queue: actions });
  return { actions, service, queue, moves, checks, checkLogs };
}

export type JoinedRuns = ReturnType<typeof joinRuns>;
