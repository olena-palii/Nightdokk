import type { RemoteGitPort } from '../core/executor.ts';
import type { Ask } from './ask.ts';

export const remoteGit = (ask: Ask): RemoteGitPort => ({
  push: async ({ project, url, branch, commit }, signal) => (await ask('git.push', { project, url, branch, commit }, { signal })).pushed,
  newSubjects: async (project, commit) => (await ask('git.new_subjects', { project, commit })).subjects,
  hasWork: async (project, commit, base) => (await ask('git.has_work', { project, commit, base })).has_work,
  refreshCopy: async ({ project, url, base }, signal) => {
    await ask('git.refresh_copy', { project, url, base }, { signal });
  },
  writeNewestBase: async ({ project, base, known, session, name }) =>
    (await ask('git.write_newest_base', { project, base, known, session, name })).made,
});
