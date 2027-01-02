import { EventEmitter } from 'node:events';
import { nextTick } from 'node:process';
import { expect, it, vi } from 'vitest';
import { EXECUTOR_PROGRAM } from '../test/executorProgram.ts';
import { startExecutor } from './startExecutor.ts';

vi.mock(import('node:child_process'), async (original) => ({
  ...(await original()),
  spawn: vi.fn(() => {
    const child = new EventEmitter();
    nextTick(() => child.emit('error', new Error('spawn EMFILE')));
    return child;
  }) as never,
}));

it('reports a computer without free files, where the process has no streams', async () => {
  await expect(startExecutor({ ...EXECUTOR_PROGRAM, data: 'unused' })).rejects.toMatchObject({
    kind: 'node_unavailable',
    cause: { message: 'spawn EMFILE' },
  });
});
