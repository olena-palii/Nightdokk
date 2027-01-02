import { statfs } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { DiskFullError } from '../core/errors.ts';
import { serverDisk } from './serverDisk.ts';

vi.mock('node:fs/promises', () => ({ statfs: vi.fn() }));

const free = (blocks: number): void => void vi.mocked(statfs).mockResolvedValue({ bavail: blocks, bsize: 4096 } as never);

it('the disk of the server needs 1 GB that is free right now', async () => {
  free(244_141);
  await serverDisk('/data').checkFreeSpace();
  expect(vi.mocked(statfs)).toHaveBeenCalledWith('/data');
  free(244_140);
  const check = serverDisk('/data').checkFreeSpace();
  await expect(check).rejects.toThrow(DiskFullError);
  await expect(check).rejects.toThrow('Insufficient disk space at /data: 0.9 GB available, 1.0 GB required');
});
