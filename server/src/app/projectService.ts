import { ExpectedError, InvalidProjectPathError, NodeUnavailableError, VcsError } from '../core/errors.ts';
import type { Executors, ProjectFolderPort } from '../core/executor.ts';
import { newId } from '../core/ids.ts';
import type { Log } from '../core/log.ts';
import { create } from '../core/model.ts';
import { Project, type ProjectTheme, type WorktreeStatus } from '../core/project.ts';
import type { ClockPort } from '../core/providers.ts';
import type { ProjectRepositoryPort } from '../core/repositories.ts';

interface WantedProject {
  readonly name: string;
  readonly repo_path: string;
  readonly worktrees_root?: string | null;
  readonly default_branch?: string;
  readonly theme?: Partial<ProjectTheme>;
}

interface ProjectServiceParts {
  readonly projects: ProjectRepositoryPort;
  readonly executors: Executors;
  readonly nodeId: string;
  readonly clock: ClockPort;
  readonly log: Log;
}

function shownPath(written: string): string {
  const parts = written.split('/').filter((part) => part !== '' && part !== '.');
  return written.startsWith('/') ? `/${parts.join('/')}` : parts.join('/') || '.';
}

async function requireFolder(folders: ProjectFolderPort, name: string, written: string): Promise<void> {
  if (written.startsWith('/') && (await folders.lookAt(written)).exists) return;
  throw new InvalidProjectPathError(`${name} must be an existing absolute directory: ${shownPath(written)}`);
}

export class ProjectService {
  readonly #parts: ProjectServiceParts;

  constructor(parts: ProjectServiceParts) {
    this.#parts = parts;
  }

  async createProject(wanted: WantedProject): Promise<Project> {
    const { projects, clock } = this.#parts;
    const folders = this.#folders();
    await requireFolder(folders, 'repo_path', wanted.repo_path);
    if (typeof wanted.worktrees_root === 'string') await requireFolder(folders, 'worktrees_root', wanted.worktrees_root);
    const project = create(Project, { ...wanted, id: newId(), created_at: clock.now() });
    const named = { id: project.id, folder: project.repo_path, worktrees: project.worktrees_root };
    try {
      await folders.setFolder(named);
      await folders.listWorktrees(project.id);
    } catch (error) {
      if (error instanceof VcsError) throw new InvalidProjectPathError(error.message, { cause: error });
      throw error;
    }
    projects.createProject(project);
    await this.#nameToAnExecutorThatStartedAgain(named);
    return project;
  }

  deleteProject(projectId: string): void {
    this.#parts.projects.deleteProject(projectId);
  }

  async worktreeStatuses(projectId: string): Promise<WorktreeStatus[]> {
    const { id } = this.#parts.projects.getProject(projectId);
    return this.#folders().worktreeStatuses(id);
  }

  async registerHome(home: string): Promise<void> {
    const isKnown = this.#parts.projects.listProjects().some(({ repo_path }) => repo_path === shownPath(home));
    if (isKnown) return;
    try {
      await this.createProject({ name: 'Nightdokk', repo_path: home });
    } catch (error) {
      if (!(error instanceof ExpectedError) || error instanceof NodeUnavailableError) throw error;
      this.#parts.log.error('Nightdokk could not register its own repository as a project', error);
    }
  }

  async #nameToAnExecutorThatStartedAgain(named: Parameters<ProjectFolderPort['setFolder']>[0]): Promise<void> {
    try {
      await this.#folders().setFolder(named);
    } catch (error) {
      if (!(error instanceof NodeUnavailableError)) throw error;
    }
  }

  #folders(): ProjectFolderPort {
    return this.#parts.executors.of(this.#parts.nodeId).projects;
  }
}
