import type { ProjectFolderPort } from '../core/executor.ts';
import { create } from '../core/model.ts';
import { WorktreeInfo, WorktreeStatus } from '../core/project.ts';
import type { Ask } from './ask.ts';

export const projectFolders = (ask: Ask): ProjectFolderPort => ({
  setFolder: async ({ id, folder, worktrees }) => {
    await ask('project.set_folder', { project: id, folder, worktrees });
  },
  lookAt: (path) => ask('folder.look', { path }),
  listWorktrees: async (project) => {
    const { worktrees } = await ask('git.list_worktrees', { project });
    return worktrees.map(({ path, branch, head }) => create(WorktreeInfo, { path, branch, head_sha: head }));
  },
  worktreeStatuses: async (project) => {
    const { worktrees } = await ask('git.worktree_statuses', { project });
    return worktrees.map(({ head, ...rest }) => create(WorktreeStatus, { ...rest, head_sha: head }));
  },
  remoteUrl: async (project) => (await ask('git.remote_url', { project })).url,
  manifestNames: async (project) => (await ask('git.manifest_names', { project })).names,
});
