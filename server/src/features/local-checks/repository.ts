import { z } from 'zod';
import type { LocalCheckRuns } from '../../app/runs.ts';
import { model, read } from '../../core/model.ts';
import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';
import type { PendingCheck } from './models.ts';

const PendingRow = model({ run: z.string(), commit: z.string(), project: z.string() });

export class SqliteCheckRepository implements LocalCheckRuns {
  readonly #database: Database;
  readonly #home: string;

  constructor(database: Database, home: string) {
    this.#database = database;
    this.#home = home;
  }

  isChecked(runId: string): boolean {
    const found = this.#database.get(sql`
      SELECT 1 FROM orchestrator_runs AS r
      JOIN projects AS p ON p.id = r.project_id
      WHERE r.id = ${runId} AND p.repo_path = ${this.#home}
    `);
    return found !== undefined;
  }

  pendingChecks(): PendingCheck[] {
    const rows = this.#database.all(sql`
      SELECT h.run_id AS run, h.commit_sha AS "commit", r.project_id AS project
      FROM run_heads AS h
      JOIN run_commits AS c ON c.run_id = h.run_id AND c.commit_sha = h.commit_sha
      JOIN orchestrator_runs AS r ON r.id = h.run_id
      JOIN projects AS p ON p.id = r.project_id
      WHERE c.handed_over = 1 AND c.checks_passed IS NULL
        AND r.state NOT IN ('failed', 'cancelled')
        AND p.repo_path = ${this.#home}
        AND NOT EXISTS (SELECT 1 FROM run_copies AS g WHERE g.run_id = h.run_id)
      ORDER BY r.created_at, r.id
    `);
    return rows.map((row) => read(PendingRow, row));
  }

  recordVerdict({ run, commit }: PendingCheck, passed: boolean): void {
    const updated = this.#database.run(sql`
      UPDATE run_commits SET checks_passed = ${passed}
      WHERE run_id = ${run} AND commit_sha = ${commit} AND handed_over = 1 AND checks_passed IS NULL
    `);
    if (updated !== 1) throw new Error(`Commit ${commit} of run ${run} is not waiting for a verdict`);
  }
}
