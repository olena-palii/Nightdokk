import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import { NodeUnavailableError, ProjectNotFoundError, VcsError } from '../core/errors.ts';
import { Id } from '../core/ids.ts';
import type { WorktreeStatus } from '../core/project.ts';
import type { ProjectRepositoryPort } from '../core/repositories.ts';
import { Time } from '../core/time.ts';
import { ThemeAnswer } from './answers.ts';
import { newRoutes } from './app.ts';
import { answer, INVALID_INPUT, named, operation } from './describe.ts';
import { httpErrors } from './errors.ts';

export interface ProjectParts {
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

const ofProject = z.object({ project_id: Id });

const listProjects = createRoute({
  ...operation({ name: 'list_projects', method: 'get', path: '/api/projects' }),
  responses: { 200: answer(z.array(ProjectResponse)) },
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

export function projectRoutes({ projects, worktrees }: ProjectParts): OpenAPIHono {
  const routes = newRoutes();
  const read = (projectId: string) => httpErrors([[ProjectNotFoundError, 404]], () => projects.getProject(projectId));

  routes.openapi(listProjects, (c) => c.json(projects.listProjects(), 200));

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
