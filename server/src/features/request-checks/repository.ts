import { z } from 'zod';
import type { VcsError } from '../../core/errors.ts';
import { create, model, read, readJson } from '../../core/model.ts';
import { Judgement, type RemoteError } from '../../core/pullRequests.ts';
import { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { saveRemoteProblem } from '../../database/remoteProblems.ts';
import { sql } from '../../database/sql.ts';
import type { Judged, Published } from './models.ts';

const PublishedRow = model({
  run_id: z.string(),
  node_id: z.string(),
  project_id: z.string(),
  default_branch: z.string(),
  number: z.int(),
  url: z.string(),
  published_commit: z.string(),
  waiting_since: Time,
  judgement_json: z.string().nullable(),
  read_at: Time.nullable(),
  recheck: z.enum(['wanted', 'reopening']).nullable(),
  rerun_commit: z.string().nullable(),
  conflict_fix: z.string().nullable(),
});

const WAITING = JSON.stringify(create(Judgement, { verdict: 'waiting' }));

export class SqliteRequestChecksRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  published(): Published[] {
    const rows = this.#database.all(sql`
      SELECT q.run_id, r.node_id, r.project_id, p.default_branch, q.number, q.url, q.published_commit,
        q.waiting_since, q.judgement_json, q.read_at, q.recheck, q.rerun_commit, q.conflict_fix
      FROM run_pull_requests AS q
      JOIN orchestrator_runs AS r ON r.id = q.run_id
      JOIN projects AS p ON p.id = r.project_id
      WHERE q.state = 'open' AND q.waiting_since IS NOT NULL
        AND (
          q.recheck = 'reopening'
          OR (
            q.published_commit = q.wanted_commit
            AND r.state IN ('running', 'paused_limit', 'waiting_input')
          )
        )
      ORDER BY r.created_at, r.id
    `);
    return rows.map((row) => {
      const found = read(PublishedRow, row);
      return {
        run: found.run_id,
        node: found.node_id,
        project: found.project_id,
        number: found.number,
        commit: found.published_commit,
        url: found.url,
        base: found.default_branch,
        waiting_since: found.waiting_since,
        judgement: found.judgement_json === null ? null : readJson(Judgement, found.judgement_json),
        read_at: found.read_at,
        recheck: found.recheck,
        was_rerun: found.rerun_commit === found.published_commit,
        fixes_conflict: found.conflict_fix === 'wanted',
      };
    });
  }

  saveJudgement({ run, commit, recheck }: Published, { judgement, since, at }: Judged): void {
    const { verdict, conflict } = judgement;
    const state = verdict === 'closed' || verdict === 'merged' ? verdict : 'open';
    this.#database.transaction(() => {
      if (verdict === 'passed') this.#dropRefusalUnlessPassedBefore(run);
      this.#database.run(sql`
        UPDATE run_pull_requests
        SET judgement_json = ${JSON.stringify(judgement)}, read_at = ${at}, waiting_since = ${since}, state = ${state},
            recheck = NULL,
            conflict_fix = CASE WHEN ${conflict || verdict === 'waiting'} THEN conflict_fix END,
            problem = NULL, problem_message = NULL
        WHERE run_id = ${run} AND state = 'open' AND recheck IS ${recheck}
          AND (wanted_commit = ${commit} OR recheck = 'reopening')
      `);
      if (verdict !== 'passed' && verdict !== 'failed') return;
      this.#database.run(sql`
        UPDATE run_commits SET checks_passed = ${verdict === 'passed'} WHERE run_id = ${run} AND commit_sha = ${commit}
      `);
    });
  }

  wantRecheck({ run, commit }: Published): void {
    this.#database.transaction(() => {
      this.#database.run(sql`
        UPDATE run_pull_requests
        SET recheck = 'wanted', rerun_commit = wanted_commit, judgement_json = ${WAITING}
        WHERE run_id = ${run} AND wanted_commit = ${commit} AND recheck IS NULL
      `);
      this.#database.run(sql`DELETE FROM run_approvals WHERE run_id = ${run} AND state = 'refused'`);
    });
  }

  saveReopening({ run, commit }: Published): boolean {
    const changed = this.#database.run(sql`
      UPDATE run_pull_requests SET recheck = 'reopening'
      WHERE run_id = ${run} AND (
        recheck = 'reopening'
        OR (recheck = 'wanted' AND wanted_commit = ${commit} AND EXISTS (
          SELECT 1 FROM orchestrator_runs WHERE id = ${run}
            AND state IN ('running', 'paused_limit', 'waiting_input')
        ))
      )
    `);
    return changed === 1;
  }

  saveStartedAgain({ run }: Published, at: Time): void {
    this.#database.run(sql`
      UPDATE run_pull_requests
      SET recheck = NULL, waiting_since = ${at}, read_at = ${at}, judgement_json = ${WAITING},
          problem = NULL, problem_message = NULL
      WHERE run_id = ${run}
    `);
  }

  saveBaseFetched({ run }: Published): void {
    this.#database.run(sql`
      UPDATE run_pull_requests SET conflict_fix = 'ready' WHERE run_id = ${run} AND conflict_fix = 'wanted'
    `);
  }

  saveProblem({ run, commit }: Published, error: RemoteError | VcsError): void {
    saveRemoteProblem(this.#database, run, commit, error);
  }

  #dropRefusalUnlessPassedBefore(runId: string): void {
    this.#database.run(sql`
      DELETE FROM run_approvals WHERE run_id = ${runId} AND state = 'refused' AND EXISTS (
        SELECT 1 FROM run_pull_requests WHERE run_id = ${runId}
          AND json_extract(judgement_json, '$.verdict') != 'passed'
      )
    `);
  }
}
