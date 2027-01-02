import { z } from 'zod';
import { model, read } from '../../core/model.ts';
import { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { type Sql, sql } from '../../database/sql.ts';
import type { RunStart } from './models.ts';

const StartRow = model({ run: z.string(), node: z.string(), project: z.string(), base: z.string(), fetched_at: Time.nullable() });

export class SqliteRunCopyRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  hasCopy(runId: string): boolean {
    return this.#database.get(sql`SELECT 1 FROM run_copies WHERE run_id = ${runId}`) !== undefined;
  }

  starts(): RunStart[] {
    return this.#startsWhere(sql`1 = 1`);
  }

  startOf(runId: string): RunStart | null {
    return this.#startsWhere(sql`r.id = ${runId}`)[0] ?? null;
  }

  #startsWhere(condition: Sql): RunStart[] {
    const rows = this.#database.all(sql`
      SELECT r.id AS run, r.node_id AS node, r.project_id AS project, p.default_branch AS base, c.fetched_at
      FROM orchestrator_runs AS r
      JOIN projects AS p ON p.id = r.project_id
      LEFT JOIN run_copies AS c ON c.run_id = r.id
      WHERE ${condition} AND r.state IN ('queued', 'running')
        AND NOT EXISTS (SELECT 1 FROM sessions AS s WHERE s.orchestrator_run_id = r.id)
      ORDER BY r.rowid
    `);
    return rows.map((row) => read(StartRow, row));
  }

  saveFetched(runId: string, at: Time): void {
    this.#database.run(sql`
      INSERT INTO run_copies (run_id, fetched_at)
      SELECT ${runId}, ${at} WHERE NOT EXISTS (SELECT 1 FROM sessions WHERE orchestrator_run_id = ${runId})
      ON CONFLICT (run_id) DO UPDATE SET fetched_at = excluded.fetched_at
    `);
  }
}
