import { z } from 'zod';
import { model, read } from '../../core/model.ts';
import type { PullRequestReading, PullRequestState } from '../../core/pullRequests.ts';
import { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';
import type { Approval } from './models.ts';

const ApprovalRow = model({
  run_id: z.string(),
  node_id: z.string(),
  commit_sha: z.string(),
  number: z.int(),
  url: z.string(),
  waiting_since: Time,
  unchecked: z.int(),
});

interface Ending {
  readonly state: PullRequestState;
  readonly merged_as: string | null;
  readonly message: string | null;
}

export class SqliteRequestMergesRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  approvals(): Approval[] {
    const rows = this.#database.all(sql`
      SELECT a.run_id, r.node_id, a.commit_sha, q.number, q.url, q.waiting_since, c.unchecked
      FROM run_approvals AS a
      JOIN run_pull_requests AS q ON q.run_id = a.run_id
      JOIN orchestrator_runs AS r ON r.id = a.run_id
      JOIN run_commits AS c ON c.run_id = a.run_id AND c.commit_sha = a.commit_sha
      WHERE (
          a.state IN ('wanted', 'sending') AND q.state = 'open'
          AND q.recheck IS NULL AND r.state = 'waiting_input'
          AND q.published_commit = a.commit_sha AND q.wanted_commit = a.commit_sha
        ) OR (a.state = 'sending' AND q.state = 'merged')
      ORDER BY a.approved_at, a.run_id
    `);
    return rows.map((row) => {
      const { run_id, node_id, commit_sha, unchecked, ...found } = read(ApprovalRow, row);
      return { ...found, run: run_id, node: node_id, commit: commit_sha, without_checks: unchecked === 1 };
    });
  }

  saveSending({ run, commit }: Approval): boolean {
    const changed = this.#database.run(sql`
      UPDATE run_approvals SET state = 'sending', message = NULL
      WHERE run_id = ${run} AND commit_sha = ${commit} AND state IN ('wanted', 'sending')
        AND EXISTS (
          SELECT 1 FROM run_pull_requests AS q
          JOIN orchestrator_runs AS r ON r.id = q.run_id
          WHERE q.run_id = ${run} AND q.wanted_commit = ${commit} AND q.state = 'open'
            AND q.recheck IS NULL AND r.state = 'waiting_input'
        )
        AND NOT EXISTS (
          SELECT 1 FROM run_comments WHERE run_id = ${run} AND state IN ('open', 'told')
        )
    `);
    return changed === 1;
  }

  saveMerged(approval: Approval, mergedAs: string): void {
    this.#end(approval, { state: 'merged', merged_as: mergedAs, message: null });
  }

  saveEnded(approval: Approval, { state, head, merged_as }: PullRequestReading): void {
    const isOther = state === 'merged' && head !== approval.commit;
    this.#end(approval, { state, merged_as, message: isOther ? 'GitHub merged another commit than the approved one' : null });
  }

  saveNotSent({ run, commit }: Approval): void {
    this.#database.run(sql`
      UPDATE run_approvals SET state = 'wanted', message = NULL
      WHERE run_id = ${run} AND commit_sha = ${commit} AND state IN ('wanted', 'sending')
    `);
  }

  end(approval: Approval, reason: string | null): void {
    this.#database.transaction(() => {
      if (reason === null) this.#database.run(sql`DELETE FROM run_approvals WHERE run_id = ${approval.run}`);
      else this.saveRefused(approval, reason);
      this.#database.run(sql`UPDATE run_pull_requests SET read_at = NULL WHERE run_id = ${approval.run}`);
    });
  }

  saveRefused({ run }: Approval, message: string): void {
    this.#database.run(sql`UPDATE run_approvals SET state = 'refused', message = ${message} WHERE run_id = ${run}`);
  }

  saveWaiting({ run }: Approval, message: string): void {
    this.#database.run(sql`UPDATE run_approvals SET message = ${message} WHERE run_id = ${run}`);
  }

  #end({ run }: Approval, { state, merged_as, message }: Ending): void {
    this.#database.transaction(() => {
      const reopening = sql`SELECT 1 FROM run_pull_requests WHERE run_id = ${run} AND recheck = 'reopening'`;
      if (this.#database.get(reopening) !== undefined) return;
      this.#database.run(sql`
        UPDATE run_approvals
        SET state = ${state === 'merged' ? 'merged' : 'refused'}, merged_commit = ${merged_as}, message = ${message}
        WHERE run_id = ${run}
      `);
      this.#database.run(sql`
        UPDATE run_pull_requests SET state = ${state}, problem = NULL, problem_message = NULL WHERE run_id = ${run}
      `);
    });
  }
}
