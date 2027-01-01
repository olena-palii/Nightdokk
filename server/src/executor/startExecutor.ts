import { spawn } from 'node:child_process';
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
  node: string;
}

export async function startExecutor({ python, folder, node }: ExecutorProgram): Promise<Executor> {
  const child = spawn(python, ['-m', 'nightdokk.executor', '--node', node], {
    cwd: folder,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const connection = new Connection(child.stdout, child.stdin);
  child.once('error', (error) => connection.end(error));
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
