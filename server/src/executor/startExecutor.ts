import { type ChildProcessByStdio, spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';
import { Connection } from './connection.ts';
import { notResponding } from './executorError.ts';

interface Executor {
  connection: Connection;
  pid: number | undefined;
  stop: () => Promise<void>;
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

function hasStreams(child: { stdin: Writable | undefined; stdout: Readable | undefined }): boolean {
  return child.stdin !== undefined && child.stdout !== undefined;
}

export async function startExecutor(program: ExecutorProgram): Promise<Executor> {
  const { node } = program;
  const child = launch(program);
  const failed = new Promise<Error>((resolve) => child.once('error', resolve));
  if (!hasStreams(child)) throw notResponding(await failed);
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const connection = new Connection(child.stdout, child.stdin);
  void failed.then((error) => connection.end(error));
  const hello = await connection.hello;
  if (hello.node !== node) {
    const cause = new Error(`The executor belongs to the node ${hello.node}`);
    connection.end(cause);
    throw notResponding(cause);
  }
  return {
    connection,
    pid: child.pid,
    stop: () => {
      connection.end(new Error('The server stopped the executor'));
      return closed;
    },
  };
}
