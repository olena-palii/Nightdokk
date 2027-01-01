import { vi } from 'vitest';
import { createApi } from '../api/app.ts';
import { type CatalogParts, catalogRoutes } from '../api/catalog.ts';
import { type ProjectActions, projectRoutes } from '../api/projects.ts';
import { runRoutes } from '../api/runs.ts';
import { type SessionReadingParts, sessionReadingRoutes } from '../api/sessionReading.ts';
import type { RunActions } from '../app/runs.ts';
import { NotFoundError } from '../core/errors.ts';
import type { WorktreeStatus } from '../core/project.ts';
import { buildRuns } from '../core/runs.ts';
import type { SignIn } from '../core/starts.ts';
import { SqliteArtifactRepository } from '../database/artifacts.ts';
import { SqliteNodeRepository, SqliteProjectRepository } from '../database/catalog.ts';
import type { Database } from '../database/database.ts';
import { SqliteRunRepository } from '../database/runs.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { SqliteLimitRepository } from '../database/usage.ts';
import { ID } from './samples.ts';

export const asJson = (body: object) => ({ body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });

const notPretended = (name: string) => () => Promise.reject(new Error(`The test did not say what ${name} answers`));

export function storedApi(database: Database) {
  const world = { signIns: [] as SignIn[], down: new Set<string>() };
  const files = {
    files: vi.fn<SessionReadingParts['files']['files']>(notPretended('files')),
    previewArchive: vi.fn<SessionReadingParts['files']['previewArchive']>(notPretended('previewArchive')),
    openArtifact: vi.fn<SessionReadingParts['files']['openArtifact']>(notPretended('openArtifact')),
  };
  const sessionUsage = vi.fn<SessionReadingParts['usage']['sessionUsage']>(() => {
    throw new NotFoundError('Session not found');
  });
  const queueHolds = vi.fn<RunActions['queueHolds']>(() => []);
  const runActions = {
    start: vi.fn<RunActions['start']>(notPretended('start')),
    approve: vi.fn<RunActions['approve']>(notPretended('approve')),
    cancel: vi.fn<RunActions['cancel']>(notPretended('cancel')),
  };
  const createProject = vi.fn<ProjectActions['createProject']>(notPretended('createProject'));
  const tryAgain = vi.fn<CatalogParts['signIns']['tryAgain']>(() => {
    throw new NotFoundError('Nightdokk has no such provider');
  });
  const worktreeStatuses = vi.fn<(projectId: string) => Promise<readonly WorktreeStatus[]>>(notPretended('worktreeStatuses'));
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const records = new SqliteRunRepository(database);
  const nodes = new SqliteNodeRepository(database);
  const projects = new SqliteProjectRepository(database);
  const runs = {
    listRuns: (query: Parameters<typeof records.listRunRecords>[0]) => buildRuns(records.listRunRecords(query)),
    getRun: (id: string) => {
      const [run] = buildRuns(records.getRunRecords(id));
      if (run === undefined) throw new NotFoundError(`Run not found: ${id}`);
      return run;
    },
  };
  const app = createApi({
    startId: 'this start',
    log,
    routes: [
      catalogRoutes({ nodes, limits: new SqliteLimitRepository(database), signIns: { listSignIns: () => world.signIns, tryAgain } }),
      projectRoutes({
        projects,
        worktrees: { worktreeStatuses },
        actions: {
          createProject,
          deleteProject: (id) => {
            projects.deleteProject(id);
          },
        },
      }),
      runRoutes({ runs, nodes, states: { isDown: (id) => world.down.has(id) }, actions: { ...runActions, queueHolds } }),
      sessionReadingRoutes({
        sessions: new SqliteSessionRepository(database),
        artifacts: new SqliteArtifactRepository(database),
        usage: { sessionUsage },
        files,
        log,
      }),
    ],
  });
  const answerTo = async (path: string, init: RequestInit): Promise<{ status: number; body: unknown }> => {
    const response = await app.request(path, init);
    return { status: response.status, body: await response.json() };
  };
  const ask = (path: string) => answerTo(path, {});
  const post = (path: string, body?: object) => answerTo(path, { method: 'POST', ...(body === undefined ? {} : asJson(body)) });
  return { app, ask, post, runActions, createProject, tryAgain, world, files, sessionUsage, queueHolds, worktreeStatuses, log };
}

export const SESSION = `/api/sessions/${ID}`;
