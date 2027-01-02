import { z } from 'zod';
import { model, read } from '../../core/model.ts';
import type { OpenComment, ToldComment } from '../../core/requestComments.ts';
import type { Database } from '../../database/database.ts';
import { inserted, sql } from '../../database/sql.ts';
import type { RunComments } from '../pull-requests/pullRequests.ts';
import type { SentComment, Watched } from './models.ts';

const WatchedRow = model({ run: z.string(), node: z.string(), number: z.int(), url: z.string() });
const OpenRow = model({ told: z.int().nullable(), settled: z.int().nullable() });
const ToldRow = model({ key: z.int(), place: z.string().nullable(), text: z.string() });
const SentRow = model({ key: z.int(), comment: z.string(), thread: z.string().nullable(), url: z.string(), session: z.string() });
const IdRow = model({ comment_id: z.string() });

export class SqliteRequestCommentsRepository implements RunComments {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  hasOpen(runId: string): boolean {
    const row = this.#database.get(sql`
      SELECT MAX(state = 'told') AS told, MIN(settled) AS settled FROM run_comments
      WHERE run_id = ${runId} AND state IN ('open', 'told')
    `);
    const { told, settled } = read(OpenRow, row);
    return told === 1 || settled === 1;
  }

  tell(runId: string): ToldComment[] {
    return this.#database.transaction(() => {
      this.#database.run(sql`UPDATE run_comments SET state = 'told' WHERE run_id = ${runId} AND state = 'open'`);
      return this.#database
        .all(
          sql`
          SELECT id AS key, place, text FROM run_comments
          WHERE run_id = ${runId} AND state IN ('told', 'sent') ORDER BY id
        `,
        )
        .map((row) => read(ToldRow, row));
    });
  }

  sent(runId: string): void {
    this.#database.run(sql`UPDATE run_comments SET state = 'sent' WHERE run_id = ${runId} AND state = 'told'`);
  }

  watched(): Watched[] {
    return this.#database
      .all(
        sql`
        SELECT q.run_id AS run, r.node_id AS node, q.number, q.url FROM run_pull_requests AS q
        JOIN orchestrator_runs AS r ON r.id = q.run_id
        WHERE q.state = 'open' AND q.waiting_since IS NOT NULL
          AND r.state IN ('running', 'paused_limit', 'waiting_input')
        ORDER BY r.created_at, r.id
      `,
      )
      .map((row) => read(WatchedRow, row));
  }

  sentIds(runId: string): string[] {
    return this.#database
      .all(sql`SELECT comment_id FROM run_comments WHERE run_id = ${runId} AND state IN ('told', 'sent', 'answered')`)
      .map((row) => read(IdRow, row).comment_id);
  }

  saveOpen(runId: string, found: readonly OpenComment[], settled: boolean): void {
    this.#database.transaction(() => {
      this.#database.run(sql`DELETE FROM run_comments WHERE run_id = ${runId} AND state = 'open'`);
      for (const { id, thread, url, place, text } of found) {
        const row = { run_id: runId, comment_id: id, thread_id: thread, url, place, text, settled, state: 'open' };
        this.#database.run(sql`INSERT INTO run_comments ${inserted(row)} ON CONFLICT (run_id, comment_id) DO NOTHING`);
      }
    });
  }

  toAnswer(runId: string): SentComment[] {
    return this.#database
      .all(
        sql`
        SELECT c.id AS key, c.comment_id AS comment, c.thread_id AS thread, c.url, s.id AS session
        FROM run_comments AS c
        JOIN run_pull_requests AS q ON q.run_id = c.run_id
        JOIN sessions AS s ON s.id = (
          SELECT id FROM sessions WHERE orchestrator_run_id = c.run_id ORDER BY rowid DESC LIMIT 1
        )
        WHERE c.run_id = ${runId} AND c.state = 'sent' AND s.state = 'completed'
          AND q.published_commit = q.wanted_commit
          AND json_extract(s.branch_fetch_json, '$.head') = q.published_commit
        ORDER BY c.id
      `,
      )
      .map((row) => read(SentRow, row));
  }

  saveAnswered(key: number): void {
    this.#database.run(sql`UPDATE run_comments SET state = 'answered' WHERE id = ${key}`);
  }
}
