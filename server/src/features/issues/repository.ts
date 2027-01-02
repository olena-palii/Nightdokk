import { read } from '../../core/model.ts';
import type { Database } from '../../database/database.ts';
import { assigned, columns, inserted, sql } from '../../database/sql.ts';
import { type Decision, Issue } from './models.ts';

const ISSUE_COLUMNS = columns([
  'id',
  'run_id',
  'source',
  'found_by',
  'title',
  'details',
  'priority',
  'decision',
  'decision_reason',
  'useful',
  'process_cause',
  'created_at',
]);

export class SqliteIssueRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  runExists(runId: string): boolean {
    return this.#database.get(sql`SELECT 1 FROM orchestrator_runs WHERE id = ${runId}`) !== undefined;
  }

  listForRun(runId: string): Issue[] {
    return this.#database
      .all(sql`SELECT ${ISSUE_COLUMNS} FROM issues WHERE run_id = ${runId} ORDER BY created_at, rowid`)
      .map((row) => this.#issue(row));
  }

  add({ tags, ...fields }: Issue & { readonly decision: null }): void {
    this.#database.transaction(() => {
      this.#database.run(sql`INSERT INTO issues ${inserted(fields)}`);
      for (const tag of tags) this.#database.run(sql`INSERT INTO issue_tags ${inserted({ issue_id: fields.id, tag })}`);
    });
  }

  setDecision(issueId: string, { kind, reason, useful }: Decision): Issue | null {
    const fields = { decision: kind, decision_reason: reason, useful };
    return this.#database.transaction(() => {
      this.#database.run(sql`UPDATE issues SET ${assigned(fields)} WHERE id = ${issueId}`);
      const row = this.#database.get(sql`SELECT ${ISSUE_COLUMNS} FROM issues WHERE id = ${issueId}`);
      return row === undefined ? null : this.#issue(row);
    });
  }

  #issue({ decision, decision_reason: reason, useful, ...fields }: Readonly<Record<string, unknown>>): Issue {
    const tags = this.#database.all(sql`SELECT tag FROM issue_tags WHERE issue_id = ${String(fields.id)} ORDER BY rowid`);
    return read(Issue, {
      ...fields,
      tags: tags.map(({ tag }) => tag),
      decision: decision === null ? null : { kind: decision, reason, useful: useful === null ? null : useful === 1 },
    });
  }
}
