import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import {
  DuplicateProjectNameError,
  InvalidProjectPathError,
  NodeUnavailableError,
  ProjectInUseError,
  ProjectNotFoundError,
  VcsError,
} from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { Project, ProjectTheme, WorktreeStatus } from '../core/project.ts';
import type { ProjectRepositoryPort } from '../core/repositories.ts';
import { textOf } from '../core/text.ts';
import { Time } from '../core/time.ts';
import { ThemeAnswer, ThemeInput } from './answers.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, jsonBody, named, operation } from './describe.ts';
import { httpErrors } from './errors.ts';

export interface NewProject {
  readonly name: string;
  readonly repo_path: string;
  readonly worktrees_root: string | null;
  readonly default_branch: string;
  readonly theme: Partial<ProjectTheme>;
}

export interface ProjectActions {
  createProject(wanted: NewProject): Promise<Project>;
  deleteProject(projectId: string): void;
}

export interface ProjectParts {
  readonly actions: ProjectActions;
  readonly projects: Pick<ProjectRepositoryPort, 'getProject' | 'listProjects'>;
  readonly worktrees: { worktreeStatuses(projectId: string): Promise<readonly WorktreeStatus[]> };
}

const ProjectResponse = named(
  'ProjectResponse',
  z.object({
    id: Id,
    name: z.string(),
    repo_path: z.string(),
    worktrees_root: z.string().nullable(),
    default_branch: z.string(),
    theme: ThemeAnswer,
    created_at: Time,
  }),
);

const WorktreeResponse = named(
  'WorktreeResponse',
  z.object({ path: z.string(), branch: z.string().nullable(), head_sha: z.string(), is_dirty: z.boolean() }),
);

const CreateProjectRequest = named(
  'CreateProjectRequest',
  z.strictObject({
    name: textOf(1, 100),
    repo_path: z.string().min(1),
    worktrees_root: z.string().nullable().optional(),
    default_branch: z.string().min(1).default('main'),
    theme: ThemeInput.default({}),
  }),
);

const ofProject = z.object({ project_id: Id });

const listProjects = createRoute({
  ...operation({ name: 'list_projects', method: 'get', path: '/api/projects' }),
  responses: { 200: answer(z.array(ProjectResponse)) },
});

const createProject = createRoute({
  ...operation({ name: 'create_project', method: 'post', path: '/api/projects' }),
  request: { body: jsonBody(CreateProjectRequest) },
  responses: { 201: answer(ProjectResponse), ...INVALID_INPUT },
});

const deleteProject = createRoute({
  ...operation({ name: 'delete_project', method: 'delete', path: '/api/projects/{project_id}' }),
  request: { params: ofProject },
  responses: { 204: { description: 'Successful Response' }, ...INVALID_INPUT },
});

const getProject = createRoute({
  ...operation({ name: 'get_project', method: 'get', path: '/api/projects/{project_id}' }),
  request: { params: ofProject },
  responses: { 200: answer(ProjectResponse), ...INVALID_INPUT },
});

const listWorktrees = createRoute({
  ...operation({ name: 'list_worktrees', method: 'get', path: '/api/projects/{project_id}/worktrees' }),
  request: { params: ofProject },
  responses: { 200: answer(z.array(WorktreeResponse).readonly()), ...INVALID_INPUT },
});

export function projectRoutes({ projects, worktrees, actions }: ProjectParts): OpenAPIHono {
  const routes = newRoutes();
  const read = (projectId: string) => httpErrors([[ProjectNotFoundError, 404]], () => projects.getProject(projectId));

  routes.openapi(listProjects, (c) => c.json(projects.listProjects(), 200));

  routes.openapi(createProject, async (c) => {
    const { worktrees_root = null, ...wanted } = c.req.valid('json');
    const created = await httpErrors(
      [
        [InvalidProjectPathError, 400],
        [DuplicateProjectNameError, 409],
        [NodeUnavailableError, 503],
      ],
      () => actions.createProject({ ...wanted, worktrees_root }),
    );
    return c.json(created, 201);
  });

  routes.openapi(deleteProject, async (c) => {
    const { project_id } = c.req.valid('param');
    await httpErrors(
      [
        [ProjectNotFoundError, 404],
        [ProjectInUseError, 409],
      ],
      () => {
        actions.deleteProject(project_id);
      },
    );
    return c.body(null, 204);
  });

  routes.openapi(getProject, async (c) => c.json(await read(c.req.valid('param').project_id), 200));

  routes.openapi(listWorktrees, async (c) => {
    const { id } = await read(c.req.valid('param').project_id);
    const found = await httpErrors(
      [
        [ProjectNotFoundError, 404],
        [VcsError, 409],
        [NodeUnavailableError, 503],
      ],
      () => worktrees.worktreeStatuses(id),
    );
    return c.json(found, 200);
  });

  return routes;
}
