import { type ChildProcessByStdio, execFile, spawn } from 'node:child_process';
import { kill } from 'node:process';
import type { Readable, Writable } from 'node:stream';
import { promisify } from 'node:util';
import { Connection } from './connection.ts';
import { notResponding } from './executorError.ts';

const LONGEST_LIST_MS = 5000;

export interface StartedExecutor {
  connection: Connection;
  pid: number | undefined;
  stop: () => Promise<void>;
  kill: () => Promise<void>;
}

interface ExecutorProgram {
  python: string;
  folder: string;
  data: string;
  node: string;
  gitleaksInstaller?: string;
  env?: NodeJS.ProcessEnv;
}

type Child = ChildProcessByStdio<Writable, Readable, null>;

function launch({ python, folder, data, node, gitleaksInstaller, env }: ExecutorProgram): Child {
  const search = gitleaksInstaller === undefined ? [] : ['--gitleaks-installer', gitleaksInstaller];
  try {
    return spawn(python, ['-m', 'nightdokk.executor', '--node', node, '--data', data, ...search], {
      cwd: folder,
      env,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
  } catch (error) {
    throw notResponding(error);
  }
}

function signalGroup(group: number, signal: NodeJS.Signals): void {
  try {
    kill(-group, signal);
  } catch {
    return;
  }
}

async function groupsStartedBy(parent: number): Promise<number[]> {
  const columns = ['pid=', 'ppid=', 'pgid='].flatMap((column) => ['-o', column]);
  try {
    const { stdout } = await promisify(execFile)('ps', ['-A', ...columns], { timeout: LONGEST_LIST_MS });
    const rows = stdout.split('\n').map((line) => line.trim().split(/\s+/).map(Number));
    return rows.flatMap(([pid, ppid, group]) => (pid !== undefined && ppid === parent && group === pid ? [pid] : []));
  } catch {
    return [];
  }
}

async function killWithPrograms(child: Child): Promise<void> {
  const { pid } = child;
  if (pid === undefined || !child.kill('SIGSTOP')) return;
  const groups = await groupsStartedBy(pid);
  if (child.exitCode !== null || child.signalCode !== null) return;
  for (const group of groups) signalGroup(group, 'SIGKILL');
  signalGroup(pid, 'SIGTERM');
  child.kill('SIGKILL');
}

function hasStreams(child: { stdin: Writable | undefined; stdout: Readable | undefined }): boolean {
  return child.stdin !== undefined && child.stdout !== undefined;
}

export async function startExecutor(program: ExecutorProgram, signal?: AbortSignal): Promise<StartedExecutor> {
  signal?.throwIfAborted();
  const { node } = program;
  const child = launch(program);
  const failed = new Promise<Error>((resolve) => child.once('error', resolve));
  if (!hasStreams(child)) throw notResponding(await failed);
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const connection = new Connection(child.stdout, child.stdin);
  void failed.then((error) => connection.end(error));
  const giveUp = (): void => {
    connection.end(signal?.reason);
    if (child.pid !== undefined) child.kill('SIGKILL');
  };
  signal?.addEventListener('abort', giveUp, { once: true });
  try {
    const hello = await connection.hello;
    if (hello.node !== node) {
      const cause = new Error(`The executor belongs to the node ${hello.node}`);
      connection.end(cause);
      throw notResponding(cause);
    }
  } catch (error) {
    await closed;
    throw error;
  } finally {
    signal?.removeEventListener('abort', giveUp);
  }
  return {
    connection,
    pid: child.pid,
    stop: () => {
      connection.end(new Error('The server stopped the executor'));
      return closed;
    },
    kill: () => killWithPrograms(child),
  };
}
