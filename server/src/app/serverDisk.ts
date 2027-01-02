import { statfs } from 'node:fs/promises';
import { DiskFullError } from '../core/errors.ts';
import { withExpectedErrors } from './logFiles.ts';
import type { ServerDisk } from './sessions.ts';

const LEAST_FREE_BYTES = 1_000_000_000;

const gigabytes = (bytes: number): string => `${(Math.floor(bytes / 100_000_000) / 10).toFixed(1)} GB`;

export const serverDisk = (folder: string): ServerDisk => ({
  async checkFreeSpace() {
    const { bavail, bsize } = await withExpectedErrors(() => statfs(folder));
    const free = bavail * bsize;
    if (free < LEAST_FREE_BYTES) {
      throw new DiskFullError(
        `Insufficient disk space at ${folder}: ${gigabytes(free)} available, ${gigabytes(LEAST_FREE_BYTES)} required`,
      );
    }
  },
});
