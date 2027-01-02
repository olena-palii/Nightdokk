import path from 'node:path';
import { AgentStarts } from '../app/agentStarts.ts';
import type { Spawn } from '../app/background.ts';
import { BranchFetches } from '../app/branchFetches.ts';
import { ConnectionWatch } from '../app/connectionWatch.ts';
import { ContainerCleanup } from '../app/containerCleanup.ts';
import { SessionContainers } from '../app/containers.ts';
import { LimitScheduler } from '../app/limitScheduler.ts';
import { LogArchive } from '../app/logArchive.ts';
import { LogReaders } from '../app/logReaders.ts';
import { NodeWatch } from '../app/nodeWatch.ts';
import { OutputEvents } from '../app/outputEvents.ts';
import { OutputLimits } from '../app/outputLimits.ts';
import { OutputReader } from '../app/outputReader.ts';
import { OwnersInUse } from '../app/ownersInUse.ts';
import { ReplyUploads } from '../app/replyUploads.ts';
import { SavedLog } from '../app/savedLog.ts';
import { serverDisk } from '../app/serverDisk.ts';
import { SessionHolds } from '../app/sessionHolds.ts';
import { SessionLaunches } from '../app/sessionLaunches.ts';
import { SessionRecovery } from '../app/sessionRecovery.ts';
import { SessionRequests } from '../app/sessionRequests.ts';
import { SessionService } from '../app/sessionService.ts';
import type { ProjectPlaceOf, ServerDisk, SessionsForRuns } from '../app/sessions.ts';
import { SessionStates } from '../app/sessionStates.ts';
import { SessionStops } from '../app/sessionStops.ts';
import { SessionTurns } from '../app/sessionTurns.ts';
import { SignIns } from '../app/signIns.ts';
import type { StartGate } from '../app/starting.ts';
import { WaitingActions } from '../app/waitingActions.ts';
import type { Executors, ExecutorsForRecovery } from '../core/executor.ts';
import { Locks } from '../core/lock.ts';
import type { Log } from '../core/log.ts';
import type { AwakeClockPort, ConnectionPort, Providers } from '../core/providers.ts';
import type { Records } from './records.ts';

const MAX_EVENTS = 10_000;
export const MAX_LOG_BYTES = 64 * 1024 * 1024;

export interface SessionNeeds {
  readonly records: Records;
  readonly executors: Executors & ExecutorsForRecovery;
  readonly nodeId: string;
  readonly clock: AwakeClockPort;
  readonly connection: ConnectionPort;
  readonly providers: Providers;
  readonly image: string;
  readonly data: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
  readonly projectPlaceOf: ProjectPlaceOf;
  readonly starts: StartGate;
  readonly spawn: Spawn;
  readonly log: Log;
  readonly agentPauses?: ConstructorParameters<typeof AgentStarts>[1];
  readonly readerPause?: (milliseconds: number) => Promise<unknown>;
}

function joinSaving({ records, executors, clock, starts, spawn, log, data }: SessionNeeds) {
  const logTurns = new Locks('log');
  const archive = new LogArchive({ logTurns, spawn }, { folder: path.join(data, 'logs'), maxStreamBytes: MAX_LOG_BYTES }, log);
  const turns = new SessionTurns();
  const states = new SessionStates(records, clock);
  const containers = new SessionContainers({ ...records, executors, clock, log });
  const stops = new SessionStops({ records, clock, turns, logTurns, states, containers, logs: archive, log });
  const inUse = new OwnersInUse();
  const cleanup = new ContainerCleanup({ ...records, executors, stops, starts, inUse, clock, log });
  return { logTurns, archive, turns, states, containers, stops, starts, inUse, cleanup };
}

type Saving = ReturnType<typeof joinSaving>;

function joinReading(needs: SessionNeeds, { logTurns, archive, states, stops }: Saving) {
  const { records, executors, providers, clock, spawn, log, readerPause } = needs;
  const { sessions } = records;
  const holds = new SessionHolds({ sessions, executors, clock, states, stops });
  const output = new OutputReader({
    sessions,
    executors,
    providers,
    clock,
    logTurns,
    savedLog: (sessionId) => new SavedLog(archive.folderOf(sessionId)),
    events: new OutputEvents(records, states, clock),
    limits: new OutputLimits(records.events, { maxEvents: MAX_EVENTS, maxBytes: MAX_LOG_BYTES }),
    states,
    stops,
  });
  const readers = new LogReaders({
    sessions,
    executors,
    clock,
    spawn,
    output,
    holds,
    stops,
    log,
    ...(readerPause && { wait: readerPause }),
  });
  return { holds, output, readers };
}

export function joinSessions(needs: SessionNeeds) {
  const { records, executors, nodeId, clock, connection, providers, image, data, environment, projectPlaceOf, spawn, log } = needs;
  const { sessions } = records;
  const saving = joinSaving(needs);
  const { archive, turns, states, containers, stops, starts, cleanup } = saving;
  const reading = joinReading(needs, saving);
  const { output, readers } = reading;
  const recovery = new SessionRecovery({ sessions, executors, states, stops, output, cleanup, logs: archive });
  const nodes = new NodeWatch({ nodes: records.nodes, executors, recovery, clock, log });
  const connections = new ConnectionWatch({ connection, providers, clock, spawn, log });
  const signIns = new SignIns({ repository: records.signIns, executors, providers, clock, log });
  const agentStarts = new AgentStarts(log, needs.agentPauses);
  const launches = new SessionLaunches({
    records,
    executors,
    connections,
    turns,
    states,
    containers,
    stops,
    starts: agentStarts,
    log,
  });
  const waitingActions = new WaitingActions({ stops, starts, spawn, log });
  const disk: ServerDisk = serverDisk(data);
  const service = new SessionService({
    records,
    executors,
    serverDisk: disk,
    projectPlaceOf,
    providers,
    image,
    clock,
    connections,
    signIns,
    starts,
    states,
    stops,
    launches,
    readers,
    uploads: new ReplyUploads({ executors, clock, log }),
    waitingActions,
  });
  const scheduler = new LimitScheduler({
    nodeId,
    sessions,
    limits: records.limits,
    executors,
    nodes,
    connections,
    signIns,
    service,
    holds: reading.holds,
    stops,
    readers,
    failedStarts: launches.failedStarts,
    clock,
    log,
  });
  const requests = new SessionRequests({ ...records, service, executors, nodes, nodeId, clock, log });
  const fetches = new BranchFetches({ sessions, stops, executors, nodes, projectPlaceOf, environment, clock, log });
  const forRuns: SessionsForRuns = {
    starts,
    signIns,
    start: (session, prompt, options) => service.start(session, prompt, options),
    continueWork: (session, prompt, saveWith) => service.continueWork(session, prompt, saveWith),
    archiveSteps: (sessionIds, endRun) => service.archiveSteps(sessionIds, endRun),
    mayStillRun: (session) => containers.mayStillRun(session),
    fetchBranch: (sessionId) => fetches.fetchOnce(sessionId),
  };
  return {
    ...saving,
    ...reading,
    nodes,
    connections,
    signIns,
    agentStarts,
    launches,
    waitingActions,
    serverDisk: disk,
    service,
    scheduler,
    requests,
    fetches,
    forRuns,
  };
}

export type JoinedSessions = ReturnType<typeof joinSessions>;
