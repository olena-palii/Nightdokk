import { ExpectedError, UnknownSourceRefError } from '../core/errors.ts';
import type { Executor, ProjectPlace } from '../core/executor.ts';
import { type Session, workspaceId } from '../core/session.ts';
import type { SessionSource } from './sessions.ts';

type PreparedSource =
  | { readonly kind: 'clone'; readonly project: ProjectPlace; readonly worktree: string | null }
  | { readonly kind: 'workspace_of'; readonly previous: string };

export class WorkspaceMissingError extends ExpectedError {
  override readonly name = 'WorkspaceMissingError';
  constructor(workspace: string) {
    super(`Run workspace is missing: ${workspace}`);
  }
}

async function worktreePath({ projects }: Pick<Executor, 'projects'>, projectId: string, sourceRef: string): Promise<string> {
  const worktrees = await projects.listWorktrees(projectId);
  const [found, ...others] = worktrees.filter(({ path, branch }) => path === sourceRef || branch === sourceRef);
  if (found === undefined || others.length > 0) {
    throw new UnknownSourceRefError(`Expected one discovered worktree for source ref '${sourceRef}'`);
  }
  const { readable } = await projects.lookAt(found.path);
  if (!readable) throw new UnknownSourceRefError(`Cannot read the worktree folder ${found.path}`);
  return found.path;
}

export async function findSource(
  executor: Pick<Executor, 'projects'>,
  { project_id, source_ref }: Session,
  source: SessionSource,
): Promise<PreparedSource> {
  if (source.kind === 'workspace_of') return source;
  if (source.kind === 'project') return { kind: 'clone', project: { id: project_id, folder: source.folder }, worktree: null };
  const worktree = await worktreePath(executor, project_id, source_ref);
  return { kind: 'clone', project: { id: project_id, folder: 'owner' }, worktree };
}

export async function prepareWorkspace(
  { files, workspaces }: Pick<Executor, 'files' | 'workspaces'>,
  session: Session,
  source: PreparedSource,
): Promise<void> {
  const workspace = { kind: 'session', id: workspaceId(session) } as const;
  await files.createFolders(session.id);
  if (source.kind === 'clone') {
    const { project, worktree } = source;
    await workspaces.clone({ project, worktree, branch: session.branch_name, workspace });
    return;
  }
  const { folder } = await workspaces.look(workspace);
  if (folder === null) throw new WorkspaceMissingError(workspace.id);
  await files.copyArtifacts(source.previous, session.id);
}
