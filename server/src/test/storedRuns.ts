import type { z } from 'zod';
import { create } from '../core/model.ts';
import { OrchestratorRun } from '../core/run.ts';
import type { Session } from '../core/session.ts';
import { later } from '../core/time.ts';
import type { Database } from '../database/database.ts';
import { SqliteOrchestratorRepository } from '../database/orchestrators.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { idOf, NOW, runFields } from './samples.ts';
import { anotherSession, storedSession } from './storedSession.ts';

export interface StoredRuns {
  readonly database: Database;
  readonly session: Session;
  readonly runs: SqliteOrchestratorRepository;
  readonly sessions: SqliteSessionRepository;
}

export function storedRuns(...numbers: readonly number[]): StoredRuns {
  const { database, session } = storedSession();
  const runs = new SqliteOrchestratorRepository(database);
  for (const number of numbers) runs.createRun(aRun(number));
  return { database, session, runs, sessions: new SqliteSessionRepository(database) };
}

export function aRun(number: number, fields: Partial<z.input<typeof OrchestratorRun>> = {}): OrchestratorRun {
  const created = later(NOW, number * 1000);
  return create(OrchestratorRun, { ...runFields, id: idOf(number), created_at: created, updated_at: created, ...fields });
}

export const aStep = (number: number, run: number, fields: Partial<Session> = {}): Session =>
  anotherSession(number, { orchestrator: { run_id: idOf(run), step_id: 'step' }, branch_name: `nightdokk/${idOf(run)}`, ...fields });
