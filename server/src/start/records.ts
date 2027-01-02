import { MAX_WORKING_RUNS } from '../app/runQueue.ts';
import { SqliteActionRepository } from '../database/actions.ts';
import { SqliteArtifactRepository } from '../database/artifacts.ts';
import { SqliteNodeRepository, SqliteProjectRepository, SqliteSnapshotRepository } from '../database/catalog.ts';
import type { Database } from '../database/database.ts';
import { SqliteEventRepository } from '../database/events.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { SqliteSignInRepository } from '../database/signIns.ts';
import { SqliteLimitRepository, SqliteTokenUsageRepository } from '../database/usage.ts';

export const recordsOf = (database: Database) => ({
  sessions: new SqliteSessionRepository(database),
  events: new SqliteEventRepository(database),
  actions: new SqliteActionRepository(database),
  artifacts: new SqliteArtifactRepository(database),
  usage: new SqliteTokenUsageRepository(database),
  limits: new SqliteLimitRepository(database),
  signIns: new SqliteSignInRepository(database, MAX_WORKING_RUNS),
  nodes: new SqliteNodeRepository(database),
  projects: new SqliteProjectRepository(database),
  snapshots: new SqliteSnapshotRepository(database),
  runs: new SqliteOrchestratorRepository(database),
});

export type Records = ReturnType<typeof recordsOf>;
