import { setTimeout as wait } from 'node:timers/promises';
import type { ProjectFolderPort } from '../core/executor.ts';
import type { Log } from '../core/log.ts';
import type { AwakeClockPort } from '../core/providers.ts';
import type { Connection } from './connection.ts';
import type { NodeExecutors } from './nodeExecutors.ts';
import { projectFolders } from './projectFolders.ts';
import { afterAwake, endWhenSilent } from './silence.ts';
import type { StartedExecutor } from './startExecutor.ts';

const PAUSES_MS = [1000, 5000, 15_000, 30_000, 60_000] as const;
const RAN_WELL_MS = 60_000;
const GREETING_MS = 60_000;
const LONGEST_END_SECONDS = 30;

type ProjectFolder = Parameters<ProjectFolderPort['setFolder']>[0];

interface KeptNode {
  id: string;
  start: (signal: AbortSignal) => Promise<StartedExecutor>;
  folders: () => readonly ProjectFolder[];
  executors: NodeExecutors;
  clock: AwakeClockPort;
  log: Log;
}

async function nameFolders({ folders, log }: KeptNode, connection: Connection, onNamed: () => void): Promise<void> {
  const port = projectFolders((...question) => connection.call(...question));
  const named = new Map<string, string>();
  for (;;) {
    const unnamed = folders().filter((project) => named.get(project.id) !== JSON.stringify(project));
    if (unnamed.length === 0) break;
    await Promise.all(
      unnamed.map(async (project) => {
        named.set(project.id, JSON.stringify(project));
        try {
          await port.setFolder(project);
        } catch (error) {
          if (!connection.isOpen) throw error;
          log.error(`The executor did not take the folder of project ${project.id}`, error);
        }
      }),
    );
  }
  onNamed();
}

async function letGo({ id, clock, log }: KeptNode, executor: StartedExecutor): Promise<void> {
  const forget = afterAwake(clock, LONGEST_END_SECONDS, () => {
    log.warning(`The executor of node ${id} did not end within ${String(LONGEST_END_SECONDS)} seconds, so it is killed`);
    void executor.kill();
  });
  try {
    await executor.stop();
  } finally {
    forget();
  }
}

async function runOnce(node: KeptNode, stopped: AbortSignal, onReady: () => void): Promise<void> {
  const executor = await node.start(AbortSignal.any([stopped, AbortSignal.timeout(GREETING_MS)]));
  const { connection } = executor;
  const stop = (): void => connection.end(stopped.reason);
  stopped.addEventListener('abort', stop, { once: true });
  const stopPings = endWhenSilent(connection, node.clock);
  try {
    if (stopped.aborted) return;
    await nameFolders(node, connection, () => {
      node.executors.connect(node.id, connection);
      onReady();
    });
    throw await connection.ended;
  } finally {
    stopped.removeEventListener('abort', stop);
    stopPings();
    await letGo(node, executor);
  }
}

export async function keepExecutor(node: KeptNode, stopped: AbortSignal): Promise<void> {
  const isStopped = (): boolean => stopped.aborted;
  let failures = 0;
  while (!isStopped()) {
    let readyFrom = Infinity;
    const onReady = (): void => {
      readyFrom = performance.now();
    };
    try {
      await runOnce(node, stopped, onReady);
    } catch (error) {
      if (!isStopped()) node.log.error(`The executor of node ${node.id} does not run`, error);
    }
    if (performance.now() - readyFrom >= RAN_WELL_MS) failures = 0;
    const pause = PAUSES_MS[Math.min(failures, PAUSES_MS.length - 1)];
    failures += 1;
    await wait(pause, undefined, { signal: stopped }).catch(() => undefined);
  }
}
