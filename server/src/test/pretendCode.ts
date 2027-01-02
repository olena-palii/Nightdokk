import type { CodeRepository } from '../core/updates.ts';

export const PRETEND_COMMIT = 'c'.repeat(40);

export const pretendCodeIn = (): CodeRepository => ({
  commit: () => Promise.resolve(PRETEND_COMMIT),
  runningCode: () => Promise.resolve({ commit: PRETEND_COMMIT, changed: false }),
  hasRemote: () => Promise.resolve(false),
  fetchMain: () => Promise.resolve(PRETEND_COMMIT),
  compareWithMain: () => Promise.resolve({ ahead: 0, behind: 0, missing: [], changed_files: [] }),
  hasFiles: () => Promise.resolve(true),
});
