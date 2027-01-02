import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { kill } from 'node:process';
import type { Readable, Writable } from 'node:stream';
import { Connection } from './connection.ts';
import { notResponding } from './executorError.ts';

export interface StartedExecutor {
  connection: Connection;
  pid: number | undefined;
  stop: () => Promise<void>;
  kill: () => void;
}

interface ExecutorProgram {
  python: string;
  folder: string;
  data: string;
  node: string;
  gitleaksInstaller?: string;
}

type Child = ChildProcessByStdio<Writable, Readable, null>;

function launch({ python, folder, data, node, gitleaksInstaller }: ExecutorProgram): Child {
  const search = gitleaksInstaller === undefined ? [] : ['--gitleaks-installer', gitleaksInstaller];
  try {
    return spawn(python, ['-m', 'nightdokk.executor', '--node', node, '--data', data, ...search], {
      cwd: folder,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
  } catch (error) {
    throw notResponding(error);
  }
}

function stopItsPrograms({ pid, exitCode, signalCode }: Child): void {
  if (pid === undefined || exitCode !== null || signalCode !== null) return;
  try {
    kill(-pid, 'SIGTERM');
  } catch {
    return;
  }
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
    child.kill('SIGKILL');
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
    kill: () => {
      stopItsPrograms(child);
      child.kill('SIGKILL');
    },
  };
}
