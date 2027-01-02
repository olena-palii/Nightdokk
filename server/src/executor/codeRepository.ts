import type { CodeRepository } from '../core/updates.ts';
import type { Ask } from './ask.ts';

export const codeRepository = (ask: Ask, folder: string): CodeRepository => ({
  commit: async () => (await ask('code.commit', { folder })).commit,
  runningCode: () => ask('code.read_version', { folder }),
  hasRemote: async () => (await ask('code.has_remote', { folder })).found,
  fetchMain: async (signal) => (await ask('code.fetch_main', { folder }, { signal })).commit,
  compareWithMain: (question) => ask('code.compare_with_main', { folder, ...question }),
  hasFiles: async (commit, files) => {
    const expected = Object.entries(files).map(([path, git_id]) => ({ path, git_id }));
    return (await ask('code.has_files', { folder, commit, files: expected })).same;
  },
});
