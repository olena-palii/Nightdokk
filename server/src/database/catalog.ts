import { z } from 'zod';
import { DuplicateProjectNameError, ProjectInUseError, ProjectNotFoundError, SnapshotNotFoundError } from '../core/errors.ts';
import { read, readJson } from '../core/model.ts';
import { ConfigSnapshot, Node, Project, ProjectTheme } from '../core/project.ts';
import type { NodeRepositoryPort, ProjectRepositoryPort, SnapshotRepositoryPort } from '../core/repositories.ts';
import type { Time } from '../core/time.ts';
import { type Database, isConstraintError, isForeignKeyError, type Row } from './database.ts';
import { columns, inserted, sql } from './sql.ts';

const LOCAL_NODE_ID = '4a045f68-3ff4-5948-8d4f-8d8e4fb10453';

const NODE_COLUMNS = columns(['id', 'name', 'transport', 'endpoint', 'capabilities_json', 'status', 'last_heartbeat_at', 'created_at']);
const PROJECT_COLUMNS = columns(['id', 'name', 'repo_path', 'worktrees_root', 'default_branch', 'theme_json', 'created_at']);
const SNAPSHOT_COLUMNS = columns(Object.keys(ConfigSnapshot.unwrap().shape));

export function registerLocalNode(database: Database, now: Time): string {
  const node = {
    id: LOCAL_NODE_ID,
    name: 'local',
    transport: 'local',
    capabilities_json: JSON.stringify(['cpu', 'xvfb']),
    status: 'online',
    created_at: now,
  };
  database.run(sql`INSERT INTO nodes ${inserted(node)} ON CONFLICT (id) DO NOTHING`);
  return LOCAL_NODE_ID;
}

function rowToNode({ transport, endpoint, capabilities_json, ...fields }: Row): Node {
  return read(Node, {
    ...fields,
    transport: transport === 'local' && endpoint === null ? { kind: transport } : { kind: transport, endpoint },
    capabilities: readJson(z.unknown(), String(capabilities_json)),
  });
}

export class SqliteNodeRepository implements NodeRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  listNodes(): Node[] {
    return this.#database.all(sql`SELECT ${NODE_COLUMNS} FROM nodes ORDER BY name`).map(rowToNode);
  }

  saveHeartbeat(nodeId: string, online: boolean, at: Time): void {
    const status = online ? 'online' : 'offline';
    this.#database.run(sql`UPDATE nodes SET status = ${status}, last_heartbeat_at = ${at} WHERE id = ${nodeId}`);
  }
}

function projectValues({ theme, ...fields }: Project) {
  const chosen = Object.entries(theme).filter(([, value]) => value !== null);
  return { ...fields, theme_json: JSON.stringify(Object.fromEntries(chosen)) };
}

const rowToProject = ({ theme_json, ...fields }: Row): Project =>
  read(Project, { ...fields, theme: readJson(ProjectTheme, String(theme_json)) });

const isNameTaken = (error: unknown): boolean =>
  error instanceof Error && isConstraintError(error) && error.message.includes('projects.name');

export class SqliteProjectRepository implements ProjectRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  createProject(project: Project): void {
    try {
      this.#database.run(sql`INSERT INTO projects ${inserted(projectValues(project))}`);
    } catch (error) {
      if (isNameTaken(error)) throw new DuplicateProjectNameError(project.name);
      throw error;
    }
  }

  getProject(projectId: string): Project {
    const row = this.#database.get(sql`SELECT ${PROJECT_COLUMNS} FROM projects WHERE id = ${projectId}`);
    if (row === undefined) throw new ProjectNotFoundError(projectId);
    return rowToProject(row);
  }

  listProjects(): Project[] {
    return this.#database.all(sql`SELECT ${PROJECT_COLUMNS} FROM projects ORDER BY created_at, name`).map(rowToProject);
  }

  deleteProject(projectId: string): void {
    if (this.#deleted(projectId) === 0) throw new ProjectNotFoundError(projectId);
  }

  #deleted(projectId: string): number {
    try {
      return this.#database.run(sql`DELETE FROM projects WHERE id = ${projectId}`);
    } catch (error) {
      if (isForeignKeyError(error)) throw new ProjectInUseError(projectId);
      throw error;
    }
  }
}

export class SqliteSnapshotRepository implements SnapshotRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  saveOrGetSnapshot(snapshot: ConfigSnapshot): ConfigSnapshot {
    return this.#database.transaction(() => {
      this.#database.run(sql`INSERT INTO config_snapshots ${inserted(snapshot)} ON CONFLICT (sha256) DO NOTHING`);
      const row = this.#database.get(sql`SELECT ${SNAPSHOT_COLUMNS} FROM config_snapshots WHERE sha256 = ${snapshot.sha256}`);
      return read(ConfigSnapshot, row);
    });
  }

  getSnapshot(snapshotId: string): ConfigSnapshot {
    const row = this.#database.get(sql`SELECT ${SNAPSHOT_COLUMNS} FROM config_snapshots WHERE id = ${snapshotId}`);
    if (row === undefined) throw new SnapshotNotFoundError(snapshotId);
    return read(ConfigSnapshot, row);
  }
}
