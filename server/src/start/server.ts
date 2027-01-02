import { performance } from 'node:perf_hooks';
import { createApi } from '../api/app.ts';
import { listen } from '../api/listen.ts';
import { type BackgroundJob, endsWithin, guarded, spawnWith } from '../app/background.ts';
import { HomeProject } from '../app/homeProject.ts';
import { NodeLoop } from '../app/nodeLoop.ts';
import { ProjectService } from '../app/projectService.ts';
import type { FeatureFlags } from '../core/flags.ts';
import { DailyBackups } from '../database/backups.ts';
import { registerLocalNode } from '../database/catalog.ts';
import type { OpenDatabase } from '../database/openDatabase.ts';
import { SqliteRetentionRepository } from '../database/retention.ts';
import { noPullRequests } from '../features/pull-requests/pullRequests.ts';
import { noCopies } from '../features/run-copies/runCopies.ts';
import type { ConsoleLog } from './consoleLog.ts';
import { endInOrder } from './endInOrder.ts';
import { recordsOf } from './records.ts';
import { RequestsUnderWay } from './requestsUnderWay.ts';
import { routesOf } from './routes.ts';
import { joinRuns } from './runs.ts';
import { joinSessions, type SessionNeeds } from './sessions.ts';
import type { StopRequest } from './stopRequest.ts';

const FIRST_LOOK_MS = 10_000;

type GivenToSessions = 'clock' | 'connection' | 'providers' | 'image' | 'data' | 'environment' | 'starts' | 'agentPauses';

export interface KeptExecutor {
  readonly executors: SessionNeeds['executors'];
  readonly keep: (stopped: AbortSignal) => Promise<void>;
  readonly ready: Promise<unknown>;
}

export interface ServerParts extends Pick<SessionNeeds, GivenToSessions> {
  readonly open: OpenDatabase;
  readonly backups: string;
  readonly home: string;
  readonly flags: FeatureFlags;
  readonly startId: string;
  readonly logsRequests: boolean;
  readonly log: Pick<ConsoleLog, 'info' | 'warning' | 'error' | 'beQuiet'>;
  readonly keepExecutor: (isRecovered: (nodeId: string) => boolean, nodeId: string) => KeptExecutor;
}

export function joinServer(parts: ServerParts) {
  const { open, clock, home, log } = parts;
  const { database } = open;
  const nodeId = registerLocalNode(database, clock.now());
  const records = recordsOf(database);
  const { executors, keep, ready } = parts.keepExecutor((node) => sessions.nodes.isRecovered(node), nodeId);
  const needs: SessionNeeds = {
    ...parts,
    records,
    executors,
    nodeId,
    projectPlaceOf: ({ project_id }) => ({ id: project_id, folder: 'owner' }),
    spawn: spawnWith(log),
  };
  const sessions = joinSessions(needs);
  const runs = joinRuns({ ...needs, database, home, joined: sessions, pullRequests: noPullRequests, sources: noCopies });
  const projects = new ProjectService({ projects: records.projects, executors, nodeId, clock, log });
  const backups = new DailyBackups(new SqliteRetentionRepository(database, log), parts.backups, () => clock.now());
  const loop = new NodeLoop({ nodeId, nodes: sessions.nodes });
  const homeProject = new HomeProject({ projects, home, log });
  const jobs: BackgroundJob[] = [];
  const api = createApi({
    startId: parts.startId,
    log,
    routes: routesOf({ ...parts, database, records, sessions, runs, projects, backups }),
  });
  return { api: new RequestsUnderWay(api, parts.logsRequests ? log : null), keep, ready, loop, homeProject, jobs };
}

export interface StartedServer {
  readonly port: number;
  end(): Promise<boolean>;
}

export async function startServer(parts: ServerParts, stop: StopRequest, address: { host: string; port: number }): Promise<StartedServer> {
  const { open, starts, log } = parts;
  const { api, keep, ready, loop, homeProject, jobs } = joinServer(parts);
  const executorStopped = new AbortController();
  const kept = keep(executorStopped.signal);
  const executorAnswers = endsWithin(Promise.race([ready, stop.asked]), FIRST_LOOK_MS);
  const run = async (job: BackgroundJob): Promise<void> => {
    await executorAnswers;
    await guarded(log, () => job.run(stop.signal), 'A background job ended unexpectedly');
  };
  const registered = run(homeProject);
  const ended = Promise.all([registered, ...[loop, ...jobs].map(run)]);
  const end = (endRequests: (waitMs: number) => Promise<void>): Promise<boolean> =>
    endInOrder({
      deadline: stop.deadline,
      starts,
      jobs: ended,
      log,
      endRequests,
      closeDatabase: () => {
        log.beQuiet();
        open.database.close();
      },
      endExecutor: () => {
        executorStopped.abort();
        return kept;
      },
    });
  await endsWithin(Promise.race([Promise.all([loop.firstLook, registered]), ended, stop.asked]), FIRST_LOOK_MS);
  try {
    const listening = await listen(api, address.port, address.host);
    log.info(`Nightdokk serves on http://${address.host.includes(':') ? `[${address.host}]` : address.host}:${String(listening.port)}`);
    const endRequests = async (waitMs: number): Promise<void> => {
      await listening.close(waitMs);
      await endsWithin(api.allAnswered(), stop.deadline - performance.now());
    };
    return { port: listening.port, end: () => end(endRequests) };
  } catch (error) {
    stop.askToStop();
    await end(() => Promise.resolve());
    throw error;
  }
}
