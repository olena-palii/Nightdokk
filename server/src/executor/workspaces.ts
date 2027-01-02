import type { AddedText, WorkspacePort } from '../core/executor.ts';
import { readLine } from './messageChecks.ts';
import type { Ask } from './ask.ts';

export const workspaces = (ask: Ask): WorkspacePort => ({
  clone: async ({ project, worktree, branch, workspace }) => {
    await ask('git.create_clone', { project, worktree, branch, workspace });
  },
  cloneCommit: async ({ project, commit, workspace }) => {
    await ask('git.clone_commit', { project, commit, workspace });
  },
  look: (workspace) => ask('workspace.look', { workspace }),
  hasUncommittedChanges: async (workspace) => (await ask('workspace.has_uncommitted_changes', { workspace })).found,
  remove: async (workspace) => {
    await ask('workspace.remove', { workspace });
  },
  fetchBranch: ({ project, workspace, branch, checked }) => ask('git.fetch_branch', { project, workspace, branch, checked }),
  addedByBranch: async ({ project, workspace, branch }) => {
    const texts: AddedText[] = [];
    const onLine = (line: string): void => {
      texts.push(readLine('git.added_by_branch', line));
    };
    const { head } = await ask('git.added_by_branch', { project, workspace, branch }, { onLine });
    return { head, texts };
  },
});
