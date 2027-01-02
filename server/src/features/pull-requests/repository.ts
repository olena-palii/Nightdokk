import { z } from 'zod';
import { InvalidValueError, type VcsError } from '../../core/errors.ts';
import { model, read, readJson } from '../../core/model.ts';
import { Judgement, type PullRequest, PullRequestState, type RemoteError } from '../../core/pullRequests.ts';
import type { Time } from '../../core/time.ts';
import type { Database } from '../../database/database.ts';
import { saveRemoteProblem } from '../../database/remoteProblems.ts';
import { assigned, sql } from '../../database/sql.ts';
import type { Publication, SavedRequest } from './models.ts';

const PublicationRow = model({
  run_id: z.string(),
  wanted_commit: z.string(),
  url: z.string().nullable(),
  state: z.string(),
  project_id: z.string(),
  node_id: z.string(),
  default_branch: z.string(),
});

const RequestRow = model({
  default_branch: z.string(),
  state: z.enum([...PullRequestState.options, 'none']).nullable(),
  wanted_commit: z.string().nullable(),
  judgement_json: z.string().nullable(),
  conflict_fix: z.string().nullable(),
  merge: z.string().nullable(),
});

export class SqlitePullRequestRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  add(runId: string, commit: string): void {
    this.#database.run(sql`
      INSERT INTO run_pull_requests (run_id, wanted_commit) VALUES (${runId}, ${commit})
      ON CONFLICT (run_id) DO UPDATE
      SET wanted_commit = excluded.wanted_commit, problem = NULL, problem_message = NULL,
          judgement_json = NULL, conflict_fix = NULL,
          recheck = CASE WHEN recheck = 'reopening' THEN recheck END
      WHERE wanted_commit <> excluded.wanted_commit
    `);
  }

  unfinished(): Publication[] {
    const rows = this.#database.all(sql`
      SELECT q.run_id, q.wanted_commit, q.url, r.state, r.project_id, r.node_id, p.default_branch
      FROM run_pull_requests AS q
      JOIN orchestrator_runs AS r ON r.id = q.run_id
      JOIN projects AS p ON p.id = r.project_id
      WHERE (q.state IS NULL OR q.state = 'open')
        AND q.recheck IS NOT 'reopening'
        AND (
          r.state = 'cancelled'
          OR (
            r.state IN ('running', 'paused_limit', 'waiting_input')
            AND q.published_commit IS NOT q.wanted_commit
          )
        )
      ORDER BY r.created_at, r.id
    `);
    return rows.map((row) => {
      const found = read(PublicationRow, row);
      return {
        run: found.run_id,
        node: found.node_id,
        project: found.project_id,
        branch: `nightdokk/${found.run_id}`,
        commit: found.wanted_commit,
        base: found.default_branch,
        cancelled: found.state === 'cancelled',
        url: found.url,
      };
    });
  }

  savePublished({ run, commit }: Publication, { number, url, state }: PullRequest, at: Time): void {
    this.#update(run, {
      published_commit: commit,
      number,
      url,
      state,
      waiting_since: at,
      judgement_json: null,
      read_at: null,
      problem: null,
      problem_message: null,
    });
  }

  saveEnded(runId: string, found: PullRequest | null): void {
    const { number, url, state } = found ?? { number: null, url: null, state: 'none' };
    this.#update(runId, { number, url, state, problem: null, problem_message: null });
  }

  saveProblem(runId: string, commit: string, error: RemoteError | VcsError): void {
    saveRemoteProblem(this.#database, runId, commit, error);
  }

  forgetConflictFix(runId: string): void {
    this.#update(runId, { conflict_fix: null });
  }

  dropApproval(runId: string): void {
    this.#database.run(sql`DELETE FROM run_approvals WHERE run_id = ${runId} AND state IN ('wanted', 'refused')`);
  }

  stopMerge(runId: string): void {
    this.#database.transaction(() => {
      this.dropApproval(runId);
      const sent = this.#database.get(sql`
        SELECT 1 FROM run_approvals AS a
        JOIN run_pull_requests AS q ON q.run_id = a.run_id
        WHERE a.run_id = ${runId} AND a.state = 'sending' AND q.state = 'open'
          AND a.commit_sha = q.wanted_commit
      `);
      if (sent !== undefined) throw new InvalidValueError('The merge is already on its way to GitHub');
    });
  }

  requestOf(runId: string): SavedRequest | null {
    const row = this.#database.get(sql`
      SELECT p.default_branch, q.state, q.wanted_commit, q.judgement_json, q.conflict_fix, a.state AS merge
      FROM run_copies AS c
      JOIN orchestrator_runs AS r ON r.id = c.run_id
      JOIN projects AS p ON p.id = r.project_id
      LEFT JOIN run_pull_requests AS q ON q.run_id = c.run_id
      LEFT JOIN run_approvals AS a ON a.run_id = c.run_id AND a.commit_sha = q.wanted_commit
      WHERE c.run_id = ${runId}
    `);
    if (row === undefined) return null;
    const found = read(RequestRow, row);
    return {
      base: found.default_branch,
      state: found.state === 'none' ? null : found.state,
      wanted: found.wanted_commit,
      judgement: found.judgement_json === null ? null : readJson(Judgement, found.judgement_json),
      may_fix_conflict: found.conflict_fix === 'ready',
      is_merging: found.merge === 'sending',
    };
  }

  #update(runId: string, fields: Parameters<typeof assigned>[0]): void {
    this.#database.run(sql`UPDATE run_pull_requests SET ${assigned(fields)} WHERE run_id = ${runId}`);
  }
}
