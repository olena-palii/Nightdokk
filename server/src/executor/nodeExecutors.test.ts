import { kill } from 'node:process';
import { expect, it } from 'vitest';
import { NodeUnavailableError } from '../core/errors.ts';
import { startedNode } from '../test/realExecutor.ts';
import { idOf } from '../test/samples.ts';
import { NodeExecutors } from './nodeExecutors.ts';

const [FIRST, SECOND] = [idOf(1), idOf(2)];
const WITHOUT_END = { lines: ['still here'], repeat: 1_000_000_000 };

it('asks the executor of the node, and says when the node has none', async () => {
  const executors = new NodeExecutors(() => true);
  const first = await startedNode(FIRST, executors);
  const second = await startedNode(SECOND, executors);
  await executors.of(SECOND).files.createFolders(idOf(9));
  await expect(first.files.createFolders(idOf(9))).resolves.toBeUndefined();
  await expect(second.files.createFolders(idOf(9))).rejects.toThrow('File exists');
  await expect(executors.of(idOf(3)).projects.lookAt(first.data)).rejects.toBeInstanceOf(NodeUnavailableError);
});

it('ends only the requests of the executor that ended, and goes on with the next one', async () => {
  const executors = new NodeExecutors(() => true);
  const first = await startedNode(FIRST, executors);
  const second = await startedNode(SECOND, executors);
  const stop = new AbortController();
  const begun = Promise.withResolvers<undefined>();
  const other = second.connection.call('executor.echo', WITHOUT_END, {
    onLine: () => begun.resolve(undefined),
    signal: stop.signal,
  });
  await begun.promise;
  const waiting = expect(first.connection.call('executor.echo', WITHOUT_END)).rejects.toMatchObject({ kind: 'node_unavailable' });
  if (first.pid === undefined) throw new Error('The executor has no process');
  kill(first.pid, 'SIGKILL');
  await waiting;
  await expect(first.projects.lookAt(first.data)).rejects.toBeInstanceOf(NodeUnavailableError);
  await expect(second.projects.lookAt(first.data)).resolves.toMatchObject({ exists: true });
  stop.abort();
  expect((await other).lines).toBeGreaterThan(0);

  await startedNode(FIRST, executors);
  await expect(first.projects.lookAt(first.data)).resolves.toMatchObject({ exists: true });
});
