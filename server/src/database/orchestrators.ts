import type { z } from 'zod';
import { NotFoundError } from '../core/errors.ts';
import { read, readJson } from '../core/model.ts';
import type { OrchestratorRepositoryPort } from '../core/repositories.ts';
import { OrchestratorRun, type RunFacts, RunReturn, WorkflowFailure } from '../core/run.ts';
import type { Session } from '../core/session.ts';
import type { Database, Row } from './database.ts';
import { rowToSession, SESSION_COLUMNS } from './sessions.ts';
import { TransactionalRepository } from './repository.ts';
import { assigned, columns, inserted, oneOf, type Sql, sql } from './sql.ts';

const RUN_COLUMNS = columns([
  'id',
  'project_id',
  'node_id',
  'snapshot_id',
  'name',
  'current_step_id',
  'state',
  'failure_json',
  'source_ref',
  'created_at',
  'updated_at',
]);
const RETURN_COLUMNS = columns(Object.keys(RunReturn.unwrap().shape));

export const jsonOrNull = <S extends z.ZodType>(schema: S, text: Row[string] | undefined): z.output<S> | null =>
  text === null ? null : readJson(schema, String(text));

const runValues = ({ failure, ...fields }: OrchestratorRun) => ({
  ...fields,
  failure_json: failure && JSON.stringify(failure),
});

const rowToRun = ({ failure_json, ...fields }: Row): OrchestratorRun =>
  read(OrchestratorRun, { ...fields, failure: jsonOrNull(WorkflowFailure, failure_json) });

const rowToReturn = (row: Row): RunReturn => read(RunReturn, { ...row, new_agent: row.new_agent === 1 });

export const runsWhere = (database: Database, condition: Sql): OrchestratorRun[] =>
  database.all(sql`SELECT ${RUN_COLUMNS} FROM orchestrator_runs WHERE ${condition}`).map(rowToRun);

const NO_FACTS: RunFacts = {
  head: null,
  handed_over: new Set(),
  checks_passed: new Map(),
  unchecked: new Set(),
  reviewed: new Set(),
  issues: [],
};

function rowToFacts({ commit_sha, handed_over, checks_passed, unchecked, reviewed }: Row): RunFacts {
  const head = String(commit_sha);
  const headIf = (flag: unknown) => new Set(flag === 1 ? [head] : []);
  return {
    head,
    handed_over: headIf(handed_over),
    checks_passed: new Map(checks_passed === null ? [] : [[head, checks_passed === 1]]),
    unchecked: headIf(unchecked),
    reviewed: headIf(reviewed),
    issues: [],
  };
}

export function factsOfRuns(database: Database, runIds: readonly string[]): Map<string, RunFacts> {
  const facts = new Map(runIds.map((id) => [id, NO_FACTS]));
  const rows = database.all(sql`
    SELECT h.run_id, h.commit_sha, c.handed_over, c.checks_passed, c.unchecked, c.reviewed
    FROM run_heads AS h
    JOIN run_commits AS c ON c.run_id = h.run_id AND c.commit_sha = h.commit_sha
    WHERE h.run_id IN ${oneOf(runIds)}
  `);
  for (const row of rows) facts.set(String(row.run_id), rowToFacts(row));
  return facts;
}

export class SqliteOrchestratorRepository extends TransactionalRepository implements OrchestratorRepositoryPort {
  createRun(run: OrchestratorRun, tags: readonly string[] = []): void {
    this.database.transaction(() => {
      for (const tag of tags) this.database.run(sql`INSERT OR IGNORE INTO run_tags ${inserted({ run_id: run.id, tag })}`);
      this.database.run(sql`INSERT INTO orchestrator_runs ${inserted(runValues(run))}`);
    });
  }

  getRun(runId: string): OrchestratorRun {
    const [run] = runsWhere(this.database, sql`id = ${runId}`);
    if (run === undefined) throw new NotFoundError(`Orchestrator run not found: ${runId}`);
    return run;
  }

  updateRun(run: OrchestratorRun): void {
    const { state, current_step_id, failure_json, updated_at } = runValues(run);
    const changes = assigned({ state, current_step_id, failure_json, updated_at });
    this.database.run(sql`UPDATE orchestrator_runs SET ${changes} WHERE id = ${run.id}`);
  }

  listRunningRuns(): OrchestratorRun[] {
    return runsWhere(this.database, sql`state IN ('running', 'paused_limit')`);
  }

  listWaitingRuns(): OrchestratorRun[] {
    return runsWhere(this.database, sql`state = 'waiting_input' ORDER BY rowid`);
  }

  listQueuedRuns(): OrchestratorRun[] {
    return runsWhere(this.database, sql`state = 'queued' ORDER BY rowid`);
  }

  stepSessions(runId: string): Session[] {
    return this.database
      .all(sql`SELECT ${SESSION_COLUMNS} FROM sessions WHERE orchestrator_run_id = ${runId} ORDER BY rowid`)
      .map(rowToSession);
  }

  runFacts(runId: string): RunFacts {
    return factsOfRuns(this.database, [runId]).get(runId) ?? NO_FACTS;
  }

  checksPassed(runId: string): Map<string, boolean> {
    const rows = this.database.all(sql`
      SELECT commit_sha, COALESCE(checks_passed, unchecked) AS passed FROM run_commits
      WHERE run_id = ${runId} AND (checks_passed IS NOT NULL OR unchecked = 1)
    `);
    return new Map(rows.map(({ commit_sha, passed }) => [String(commit_sha), passed === 1]));
  }

  listReturns(runId: string): RunReturn[] {
    return this.database.all(sql`SELECT ${RETURN_COLUMNS} FROM run_returns WHERE run_id = ${runId} ORDER BY number`).map(rowToReturn);
  }

  addReturn(returned: RunReturn): void {
    this.database.run(sql`INSERT INTO run_returns ${inserted(returned)}`);
  }

  recordHead(runId: string, commit: string, { handedOver }: { handedOver: boolean }): void {
    const head = { run_id: runId, commit_sha: commit };
    this.database.transaction(() => {
      this.database.run(sql`
        INSERT INTO run_commits ${inserted({ ...head, handed_over: handedOver })}
        ON CONFLICT (run_id, commit_sha) DO UPDATE SET handed_over = max(handed_over, excluded.handed_over)
      `);
      this.database.run(sql`
        INSERT INTO run_heads ${inserted(head)}
        ON CONFLICT (run_id) DO UPDATE SET commit_sha = excluded.commit_sha
      `);
    });
  }
}
