import { expect, it } from 'vitest';
import { DuplicateProjectNameError, ProjectInUseError, ProjectNotFoundError, SnapshotNotFoundError } from '../core/errors.ts';
import { create, InvalidDataError } from '../core/model.ts';
import { ConfigSnapshot, Project, sha256Of } from '../core/project.ts';
import { later } from '../core/time.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { emptyDatabase, storedSession } from '../test/storedSession.ts';
import { registerLocalNode, SqliteNodeRepository, SqliteProjectRepository, SqliteSnapshotRepository } from './catalog.ts';
import { sql } from './sql.ts';

const LOCAL_NODE = '4a045f68-3ff4-5948-8d4f-8d8e4fb10453';

function emptyProjects() {
  const database = emptyDatabase();
  return { database, projects: new SqliteProjectRepository(database) };
}

const aProject = (number: number, name: string, fields: Partial<Project> = {}): Project =>
  create(Project, { id: idOf(number), name, repo_path: `/tmp/${name}`, created_at: NOW, ...fields });

const PAYLOAD = '{"provider":"claude","model":"sonnet","prompt":"Їжак"}';

const aSnapshot = (number: number, fields: Partial<ConfigSnapshot> = {}): ConfigSnapshot =>
  create(ConfigSnapshot, {
    id: idOf(number),
    kind: 'session',
    sha256: sha256Of(PAYLOAD),
    payload_json: PAYLOAD,
    created_at: NOW,
    ...fields,
  });

it('project create get list and delete round trip', () => {
  const { projects } = emptyProjects();
  const zeta = aProject(1, 'zeta');
  const alpha = aProject(2, 'alpha', {
    worktrees_root: '/tmp/alpha-worktrees',
    default_branch: 'develop',
    theme: { accent_color: '#10B981', background_style: 'tint', badge_icon: 'terminal' },
  });
  const last = aProject(3, 'later', {
    theme: { accent_color: '#F59E0B', background_style: null, badge_icon: null },
    created_at: later(NOW, 10_000),
  });
  for (const project of [last, zeta, alpha]) projects.createProject(project);
  expect(projects.getProject(zeta.id)).toEqual(zeta);
  expect(projects.getProject(alpha.id)).toEqual(alpha);
  expect(projects.listProjects()).toEqual([alpha, zeta, last]);
  projects.deleteProject(zeta.id);
  expect(() => projects.getProject(zeta.id)).toThrow(new ProjectNotFoundError(zeta.id));
  expect(projects.listProjects()).toEqual([alpha, last]);
});

it('only what was chosen of a theme is saved', () => {
  const { database, projects } = emptyProjects();
  projects.createProject(aProject(1, 'plain'));
  projects.createProject(aProject(2, 'tinted', { theme: { accent_color: null, background_style: 'tint', badge_icon: null } }));
  expect(database.all(sql`SELECT theme_json FROM projects ORDER BY name`)).toEqual([
    { theme_json: '{}' },
    { theme_json: '{"background_style":"tint"}' },
  ]);
});

it('duplicate project name raises domain error', () => {
  const { projects } = emptyProjects();
  const first = aProject(1, 'nightdokk');
  projects.createProject(first);
  const second = aProject(2, 'nightdokk', { repo_path: '/tmp/other', created_at: later(NOW, 1000) });
  expect(() => projects.createProject(second)).toThrow(new DuplicateProjectNameError('nightdokk'));
  expect(projects.listProjects()).toEqual([first]);
});

it('a project id that is used twice is not called a duplicate name', () => {
  const { projects } = emptyProjects();
  projects.createProject(aProject(1, 'one'));
  expect(() => projects.createProject(aProject(1, 'two'))).toThrow('UNIQUE constraint failed: projects.id');
});

it('missing project raises not found', () => {
  const { projects } = emptyProjects();
  expect(() => projects.getProject(ID)).toThrow(new ProjectNotFoundError(ID));
  expect(() => projects.deleteProject(ID)).toThrow(new ProjectNotFoundError(ID));
});

it('a project with a session cannot be deleted', () => {
  const { database, session } = storedSession();
  const projects = new SqliteProjectRepository(database);
  expect(() => projects.deleteProject(session.project_id)).toThrow(new ProjectInUseError(session.project_id));
  expect(projects.getProject(session.project_id).name).toBe('demo');
});

it('snapshot deduplicates by sha256 and missing raises', () => {
  const snapshots = new SqliteSnapshotRepository(emptyDatabase());
  const first = aSnapshot(1);
  expect(snapshots.saveOrGetSnapshot(first)).toEqual(first);
  expect(snapshots.saveOrGetSnapshot(aSnapshot(2, { created_at: later(NOW, 300_000) }))).toEqual(first);
  expect(snapshots.getSnapshot(first.id)).toEqual(first);
  expect(() => snapshots.getSnapshot(idOf(2))).toThrow(new SnapshotNotFoundError(idOf(2)));
});

it.each([
  ['changed', sql`'{}'`],
  ['not text', sql`CAST(x'7bff' AS TEXT)`],
])('a snapshot that is %s is refused', (_, damage) => {
  const database = emptyDatabase();
  const snapshots = new SqliteSnapshotRepository(database);
  snapshots.saveOrGetSnapshot(aSnapshot(1));
  database.run(sql`UPDATE config_snapshots SET payload_json = ${damage}`);
  expect(() => snapshots.getSnapshot(idOf(1))).toThrow(InvalidDataError);
  expect(() => snapshots.getSnapshot(idOf(1))).toThrow('sha256 does not match payload_json digest');
});

it('the local node is registered once and keeps its heartbeat', () => {
  const database = emptyDatabase();
  const nodes = new SqliteNodeRepository(database);
  expect(registerLocalNode(database, NOW)).toBe(LOCAL_NODE);
  const registered = {
    id: LOCAL_NODE,
    name: 'local',
    transport: { kind: 'local' },
    capabilities: ['cpu', 'xvfb'],
    status: 'online',
    last_heartbeat_at: null,
    created_at: NOW,
  };
  expect(nodes.listNodes()).toEqual([registered]);
  nodes.saveHeartbeat(LOCAL_NODE, false, later(NOW, 1000));
  expect(registerLocalNode(database, later(NOW, 2000))).toBe(LOCAL_NODE);
  expect(nodes.listNodes()).toEqual([{ ...registered, status: 'offline', last_heartbeat_at: later(NOW, 1000) }]);
  nodes.saveHeartbeat(LOCAL_NODE, true, later(NOW, 3000));
  expect(nodes.listNodes()).toEqual([{ ...registered, last_heartbeat_at: later(NOW, 3000) }]);
});

it('lists nodes by name, and a heartbeat changes only its own', () => {
  const database = emptyDatabase();
  const nodes = new SqliteNodeRepository(database);
  registerLocalNode(database, NOW);
  database.run(sql`
    INSERT INTO nodes (id, name, transport, endpoint, capabilities_json, status, created_at)
    VALUES (${ID}, 'attic', 'remote_agent', 'https://attic.example', '["cpu","gpu"]', 'degraded', ${NOW})
  `);
  nodes.saveHeartbeat(LOCAL_NODE, false, NOW);
  expect(nodes.listNodes().map(({ name, transport, status }) => [name, transport, status])).toEqual([
    ['attic', { kind: 'remote_agent', endpoint: 'https://attic.example' }, 'degraded'],
    ['local', { kind: 'local' }, 'offline'],
  ]);
});

it('a local node with an endpoint is refused', () => {
  const database = emptyDatabase();
  registerLocalNode(database, NOW);
  database.run(sql`UPDATE nodes SET endpoint = 'https://attic.example'`);
  expect(() => new SqliteNodeRepository(database).listNodes()).toThrow(InvalidDataError);
});

it('reads the catalog also after a later version added a column', () => {
  const { database, session } = storedSession();
  for (const table of ['nodes', 'projects', 'config_snapshots']) {
    database.runScript(`ALTER TABLE ${table} ADD COLUMN added_later TEXT NOT NULL DEFAULT 'new'`);
  }
  expect(new SqliteNodeRepository(database).listNodes()).toHaveLength(1);
  expect(new SqliteProjectRepository(database).listProjects()).toHaveLength(1);
  expect(new SqliteSnapshotRepository(database).getSnapshot(session.snapshot_id).payload_json).toBe('{}');
});
