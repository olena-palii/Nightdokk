import type { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { sql } from '../../database/sql.ts';

const hasNoAnswer = (runId: string, commit: string) => sql`
  SELECT 1 FROM run_pull_requests AS q JOIN orchestrator_runs AS r ON r.id = q.run_id
  WHERE q.run_id = ${runId} AND q.published_commit = ${commit} AND q.wanted_commit = ${commit}
    AND q.state = 'open' AND r.state IN ('running', 'waiting_input')
    AND json_extract(q.judgement_json, '$.verdict') IN ('broken', 'no_checks', 'silent')
`;

export class SqliteRequestAnswersRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  continueWithoutChecks(runId: string, commit: string): boolean {
    return this.#andForgetRefusal(
      runId,
      sql`
        UPDATE run_commits SET unchecked = 1, checks_passed = NULL
        WHERE run_id = ${runId} AND commit_sha = ${commit} AND EXISTS (${hasNoAnswer(runId, commit)})
      `,
    );
  }

  checkAgain(runId: string, commit: string): boolean {
    return this.#andForgetRefusal(
      runId,
      sql`
        UPDATE run_pull_requests SET recheck = COALESCE(recheck, 'wanted')
        WHERE run_id = ${runId} AND EXISTS (${hasNoAnswer(runId, commit)}) AND NOT EXISTS (
          SELECT 1 FROM run_approvals WHERE run_id = ${runId} AND state IN ('wanted', 'sending')
        )
      `,
    );
  }

  approve(runId: string, commit: string, at: Time): boolean {
    const changed = this.#database.run(sql`
      INSERT INTO run_approvals (run_id, commit_sha, approved_by, approved_at, state)
      SELECT q.run_id, q.wanted_commit, 'owner', ${at}, 'wanted'
      FROM run_pull_requests AS q
      JOIN orchestrator_runs AS r ON r.id = q.run_id
      JOIN run_commits AS c ON c.run_id = q.run_id AND c.commit_sha = q.wanted_commit
      WHERE q.run_id = ${runId} AND q.wanted_commit = ${commit} AND q.published_commit = ${commit}
        AND q.state = 'open' AND q.recheck IS NULL AND q.conflict_fix IS NULL
        AND r.state = 'waiting_input' AND (c.checks_passed = 1 OR c.unchecked = 1)
        AND json_extract(q.judgement_json, '$.conflict') = 0
        AND NOT EXISTS (
          SELECT 1 FROM run_comments AS n WHERE n.run_id = q.run_id AND n.state IN ('open', 'told')
        )
      ON CONFLICT (run_id) DO UPDATE SET
        commit_sha = excluded.commit_sha,
        approved_at = excluded.approved_at,
        message = NULL,
        state = CASE
          WHEN run_approvals.state = 'sending' AND run_approvals.commit_sha = excluded.commit_sha THEN 'sending'
          ELSE 'wanted'
        END
    `);
    return changed === 1;
  }

  fixConflict(runId: string, commit: string): boolean {
    const changed = this.#database.run(sql`
      UPDATE run_pull_requests SET conflict_fix = COALESCE(conflict_fix, 'wanted')
      WHERE run_id = ${runId} AND wanted_commit = ${commit} AND state = 'open'
        AND json_extract(judgement_json, '$.conflict') = 1
        AND run_id IN (SELECT id FROM orchestrator_runs WHERE state = 'waiting_input')
    `);
    return changed === 1;
  }

  #andForgetRefusal(runId: string, update: ReturnType<typeof sql>): boolean {
    return this.#database.transaction(() => {
      if (this.#database.run(update) !== 1) return false;
      this.#database.run(sql`DELETE FROM run_approvals WHERE run_id = ${runId} AND state = 'refused'`);
      return true;
    });
  }
}
