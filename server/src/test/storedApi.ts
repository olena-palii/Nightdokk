import { vi } from 'vitest';
import { createApi } from '../api/app.ts';
import { catalogRoutes } from '../api/catalog.ts';
import { projectRoutes } from '../api/projects.ts';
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
  const worktreeStatuses = vi.fn<(projectId: string) => Promise<readonly WorktreeStatus[]>>(notPretended('worktreeStatuses'));
  const log = { info: vi.fn(), warning: vi.fn(), error: vi.fn() };
  const records = new SqliteRunRepository(database);
  const nodes = new SqliteNodeRepository(database);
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
      catalogRoutes({ nodes, limits: new SqliteLimitRepository(database), signIns: { listSignIns: () => world.signIns } }),
      projectRoutes({ projects: new SqliteProjectRepository(database), worktrees: { worktreeStatuses } }),
      runRoutes({ runs, nodes, states: { isDown: (id) => world.down.has(id) }, queue: { queueHolds } }),
      sessionReadingRoutes({
        sessions: new SqliteSessionRepository(database),
        artifacts: new SqliteArtifactRepository(database),
        usage: { sessionUsage },
        files,
        log,
      }),
    ],
  });
  const ask = async (path: string): Promise<{ status: number; body: unknown }> => {
    const response = await app.request(path);
    return { status: response.status, body: await response.json() };
  };
  return { app, ask, world, files, sessionUsage, queueHolds, worktreeStatuses, log };
}

export const SESSION = `/api/sessions/${ID}`;
