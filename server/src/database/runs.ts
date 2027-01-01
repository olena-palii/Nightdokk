import { z } from 'zod';
import { NotFoundError } from '../core/errors.ts';
import { EVENT_PAYLOADS, TruncatedPayload } from '../core/events.ts';
import { read, readJson } from '../core/model.ts';
import { Judgement, RequestMerge, RunPullRequest } from '../core/pullRequests.ts';
import type { RunRecords, RunRepositoryPort } from '../core/repositories.ts';
import type { RunQuery } from '../core/run.ts';
import { TokenCounts } from '../core/usage.ts';
import type { Database, Row } from './database.ts';
import { factsOfRuns, jsonOrNull, runsWhere } from './orchestrators.ts';
import { rowToSession, SESSION_COLUMNS } from './sessions.ts';
import { oneOf, type Sql, sql } from './sql.ts';

const TOO_LONG = 'This question is too long to show.';
const QuestionPayload = z.union([EVENT_PAYLOADS.input_requested, TruncatedPayload]);

const headsQuery = ({ project_id, kind, asking, before, limit }: RunQuery): Sql => sql`
  WITH heads AS (
    SELECT id, project_id, created_at, 'workflow' AS kind FROM orchestrator_runs
    UNION ALL
    SELECT id, project_id, created_at, 'session' AS kind FROM sessions WHERE orchestrator_run_id IS NULL
  ),
  cursor AS (SELECT created_at, id FROM heads WHERE id = ${before})
  SELECT id FROM heads
  WHERE (${project_id} IS NULL OR project_id = ${project_id})
    AND (${kind} IS NULL OR kind = ${kind})
    AND (NOT ${asking} OR id IN (
      SELECT COALESCE(orchestrator_run_id, id) FROM sessions
      WHERE question_id IS NOT NULL AND archived_at IS NULL
    ))
    AND (${before} IS NULL OR EXISTS (
      SELECT 1 FROM cursor
      WHERE heads.created_at < cursor.created_at
        OR (heads.created_at = cursor.created_at AND heads.id < cursor.id)
    ))
  ORDER BY created_at DESC, id DESC
  LIMIT ${limit}
`;

const headQuery = (id: string): Sql => sql`
  SELECT 1 FROM orchestrator_runs WHERE id = ${id}
  UNION ALL
  SELECT 1 FROM sessions WHERE id = ${id} AND orchestrator_run_id IS NULL
`;

const textsById = (rows: readonly Row[]): Map<string, string[]> =>
  new Map([...Map.groupBy(rows, ({ id }) => String(id))].map(([id, own]) => [id, own.map(({ text }) => String(text))]));

function questionText(payload_json: string): string {
  const payload = readJson(QuestionPayload, payload_json);
  return 'prompt' in payload ? payload.prompt : TOO_LONG;
}

const rowToPullRequest = ({ judgement, merge, ...fields }: Row): RunPullRequest =>
  read(RunPullRequest, { ...fields, judgement: jsonOrNull(Judgement, judgement), merge: jsonOrNull(RequestMerge, merge) });

export class SqliteRunRepository implements RunRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  listRunRecords(query: RunQuery): RunRecords {
    if (query.before !== null && this.#database.get(headQuery(query.before)) === undefined) {
      throw new NotFoundError(`Run not found: ${query.before}`);
    }
    return this.#records(this.#database.all(headsQuery(query)).map(({ id }) => String(id)));
  }

  getRunRecords(runId: string): RunRecords {
    return this.#records([runId]);
  }

  #records(ids: readonly string[]): RunRecords {
    const workflows = runsWhere(this.#database, sql`id IN ${oneOf(ids)}`);
    const sessions = this.#database
      .all(
        sql`
          SELECT ${SESSION_COLUMNS} FROM sessions
          WHERE (orchestrator_run_id IS NULL AND id IN ${oneOf(ids)}) OR orchestrator_run_id IN ${oneOf(ids)}
          ORDER BY rowid
        `,
      )
      .map(rowToSession);
    const sessionIds = oneOf(sessions.map(({ id }) => id));
    return {
      sessions,
      workflows,
      facts: factsOfRuns(
        this.#database,
        workflows.map(({ id }) => id),
      ),
      questions: this.#questions(sessionIds),
      pull_requests: this.#pullRequests(oneOf(ids)),
      models: this.#models(sessionIds),
      tags: textsById(this.#database.all(sql`SELECT run_id AS id, tag AS text FROM run_tags WHERE run_id IN ${oneOf(ids)} ORDER BY tag`)),
      usage: this.#usage(sessionIds),
    };
  }

  #questions(sessionIds: Sql): Map<string, string> {
    const rows = this.#database.all(sql`
      SELECT s.id, e.payload_json FROM sessions AS s
      JOIN events AS e ON e.id = s.question_id
      WHERE s.id IN ${sessionIds}
    `);
    return new Map(rows.map(({ id, payload_json }) => [String(id), questionText(String(payload_json))]));
  }

  #pullRequests(runIds: Sql): Map<string, RunPullRequest> {
    const rows = this.#database.all(sql`
      SELECT c.run_id, q.wanted_commit AS "commit", q.number, q.url, NULLIF(q.state, 'none') AS state,
        q.judgement_json AS judgement, q.read_at, q.problem, q.problem_message AS message,
        CASE WHEN a.state IS NOT NULL THEN json_object('state', a.state, 'message', a.message) END AS merge
      FROM run_copies AS c LEFT JOIN run_pull_requests AS q ON q.run_id = c.run_id
        LEFT JOIN run_approvals AS a ON a.run_id = c.run_id AND a.commit_sha = q.wanted_commit
      WHERE c.run_id IN ${runIds}
    `);
    return new Map(rows.map(({ run_id, ...fields }) => [String(run_id), rowToPullRequest(fields)]));
  }

  #models(sessionIds: Sql): Map<string, string[]> {
    return textsById(
      this.#database.all(sql`
        SELECT DISTINCT session_id AS id, model AS text FROM token_usage
        WHERE model IS NOT NULL AND session_id IN ${sessionIds}
        ORDER BY model
      `),
    );
  }

  #usage(sessionIds: Sql): Map<string, TokenCounts> {
    const rows = this.#database.all(sql`
      SELECT session_id, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
        SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_write_tokens) AS cache_write_tokens
      FROM token_usage
      WHERE session_id IN ${sessionIds}
      GROUP BY session_id
    `);
    return new Map(rows.map(({ session_id, ...counts }) => [String(session_id), read(TokenCounts, counts)]));
  }
}
