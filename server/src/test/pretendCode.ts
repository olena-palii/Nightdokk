import type { CodeRepository } from '../core/updates.ts';

const COMMIT = 'c'.repeat(40);

export const pretendCodeIn = (): CodeRepository => ({
  commit: () => Promise.resolve(COMMIT),
  runningCode: () => Promise.resolve({ commit: COMMIT, changed: false }),
  hasRemote: () => Promise.resolve(false),
  fetchMain: () => Promise.resolve(COMMIT),
  compareWithMain: () => Promise.resolve({ ahead: 0, behind: 0, missing: [], changed_files: [] }),
  hasFiles: () => Promise.resolve(true),
});
