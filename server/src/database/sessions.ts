import { z } from 'zod';
import { NotFoundError } from '../core/errors.ts';
import { read, readJson } from '../core/model.ts';
import type { SessionRepositoryPort, SynchronousWork } from '../core/repositories.ts';
import { Session } from '../core/session.ts';
import { type SessionState, TERMINAL_STATES, WORKING_STATES } from '../core/stateMachine.ts';
import type { Database, Row } from './database.ts';
import { assigned, columns, inserted, sql } from './sql.ts';

const PLAIN_COLUMNS = [
  'id',
  'node_id',
  'project_id',
  'snapshot_id',
  'title',
  'provider',
  'agent',
  'mode',
  'state',
  'provider_session_id',
  'container_id',
  'source_ref',
  'branch_name',
  'error_message',
  'started_at',
  'finished_at',
  'created_at',
  'updated_at',
  'stream_line_offset',
  'needs_graphics',
  'pinned',
  'stop_count',
  'last_activity_at',
  'open_tool_calls',
  'question_id',
  'archived_at',
] as const satisfies readonly (keyof Session)[];

const OTHER_COLUMNS = [
  'orchestrator_run_id',
  'orchestrator_step_id',
  'resume_at',
  'branch_fetch_json',
  'recovery_json',
  'stop_kind',
  'stop_acknowledged',
] as const;

export const SESSION_COLUMNS = sql`
  ${columns([...PLAIN_COLUMNS, ...OTHER_COLUMNS].map((name) => `sessions.${name}`))}, EXISTS (
    SELECT 1 FROM session_actions AS a
    WHERE a.session_id = sessions.id AND a.kind = 'cancel' AND a.state = 'waiting'
  ) AS cancelling, EXISTS (
    SELECT 1 FROM session_actions AS a
    WHERE a.session_id = sessions.id AND a.kind = 'archive' AND a.state = 'waiting'
  ) AS archiving, EXISTS (
    SELECT 1 FROM session_actions AS a
    WHERE a.session_id = sessions.id AND a.ending_json IS NOT NULL AND a.state = 'waiting'
  ) AS ending
`;

type OtherValues = Record<(typeof OTHER_COLUMNS)[number], string | boolean | null>;

const linkValues = (link: Session['orchestrator']) => ({
  orchestrator_run_id: link?.run_id ?? null,
  orchestrator_step_id: link?.step_id ?? null,
});

const stopValues = (stop: Session['stop']) => ({ stop_kind: stop?.kind ?? null, stop_acknowledged: stop?.acknowledged ?? false });

export function sessionValues(session: Session) {
  const others: OtherValues = {
    ...linkValues(session.orchestrator),
    ...stopValues(session.stop),
    resume_at: session.paused_limit?.resume_at ?? null,
    branch_fetch_json: session.branch_fetch && JSON.stringify(session.branch_fetch),
    recovery_json: JSON.stringify(session.recovery),
  };
  return { ...Object.fromEntries(PLAIN_COLUMNS.map((name) => [name, session[name]])), ...others };
}

const jsonOf = (text: unknown): unknown => readJson(z.unknown(), String(text));

export function rowToSession(row: Row): Session {
  const {
    orchestrator_run_id: run_id,
    orchestrator_step_id: step_id,
    resume_at,
    branch_fetch_json,
    recovery_json,
    stop_kind,
    stop_acknowledged,
    ...fields
  } = row;
  return read(Session, {
    ...fields,
    orchestrator: run_id === null && step_id === null ? null : { run_id, step_id },
    paused_limit: resume_at === null ? null : { resume_at },
    branch_fetch: branch_fetch_json === null ? null : jsonOf(branch_fetch_json),
    recovery: jsonOf(recovery_json),
    stop: stop_kind === null ? null : { number: row.stop_count, kind: stop_kind, acknowledged: stop_acknowledged === 1 },
    needs_graphics: row.needs_graphics === 1,
    pinned: row.pinned === 1,
    cancelling: row.cancelling === 1,
    archiving: row.archiving === 1,
    ending: row.ending === 1,
  });
}

const sessionNotFound = (id: string): NotFoundError => new NotFoundError(`Session not found: ${id}`);

export class SqliteSessionRepository implements SessionRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  transaction<T>(work: SynchronousWork<T>): T {
    return this.#database.transaction(work);
  }

  createSession(session: Session, tags: readonly string[] = []): void {
    const run_id = session.orchestrator?.run_id ?? session.id;
    this.#database.transaction(() => {
      this.#database.run(sql`INSERT INTO sessions ${inserted(sessionValues(session))}`);
      for (const tag of new Set(tags)) this.#database.run(sql`INSERT OR IGNORE INTO run_tags ${inserted({ run_id, tag })}`);
    });
  }

  getSession(sessionId: string): Session {
    const row = this.#database.get(sql`SELECT ${SESSION_COLUMNS} FROM sessions WHERE id = ${sessionId}`);
    if (row === undefined) throw sessionNotFound(sessionId);
    return rowToSession(row);
  }

  updateSession(session: Session): void {
    const changed = this.#database.run(sql`UPDATE sessions SET ${assigned(sessionValues(session))} WHERE id = ${session.id}`);
    if (changed === 0) throw sessionNotFound(session.id);
  }

  listSessions({ projectId, state, tag }: { projectId?: string; state?: SessionState; tag?: string } = {}): Session[] {
    return this.#database
      .all(
        sql`
          SELECT ${SESSION_COLUMNS} FROM sessions
          WHERE project_id = COALESCE(${projectId ?? null}, project_id)
            AND state = COALESCE(${state ?? null}, state)
            AND (${tag === undefined} OR EXISTS (
                SELECT 1 FROM run_tags
                WHERE run_id = COALESCE(sessions.orchestrator_run_id, sessions.id) AND tag = ${tag ?? null}
            ))
          ORDER BY created_at, id
        `,
      )
      .map(rowToSession);
  }

  listResumableSessions(): Session[] {
    return this.#database
      .all(
        sql`
          SELECT ${SESSION_COLUMNS} FROM sessions
          WHERE state = 'paused_limit' AND archived_at IS NULL AND NOT archiving AND NOT cancelling
          ORDER BY created_at, id
        `,
      )
      .map(rowToSession);
  }

  listRunningSessions(): Session[] {
    return this.#database.all(sql`SELECT ${SESSION_COLUMNS} FROM sessions WHERE state = 'running'`).map(rowToSession);
  }

  listUnfetchedSessions(): Session[] {
    return this.#database
      .all(
        sql`
          SELECT ${SESSION_COLUMNS} FROM sessions
          WHERE branch_fetch_json IS NULL AND NOT archiving
            AND (archived_at IS NOT NULL OR state IN (SELECT value FROM json_each(${JSON.stringify([...TERMINAL_STATES])})))
          ORDER BY created_at, id
        `,
      )
      .map(rowToSession);
  }

  hasWorkingSession(): boolean {
    const states = JSON.stringify([...WORKING_STATES]);
    return this.#database.get(sql`SELECT 1 FROM sessions WHERE state IN (SELECT value FROM json_each(${states})) LIMIT 1`) !== undefined;
  }
}
