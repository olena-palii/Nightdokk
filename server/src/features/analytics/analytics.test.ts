import { expect, it } from 'vitest';
import { create } from '../../core/model.ts';
import { sha256Of } from '../../core/project.ts';
import type { Session } from '../../core/session.ts';
import { later } from '../../core/time.ts';
import { TokenCounts } from '../../core/usage.ts';
import type { Database } from '../../database/database.ts';
import { SqliteSessionRepository } from '../../database/sessions.ts';
import { inserted, sql } from '../../database/sql.ts';
import { SqliteTokenUsageRepository } from '../../database/usage.ts';
import { featureApi } from '../../test/featureApi.ts';
import { ID, idOf, NOW } from '../../test/samples.ts';
import { aRun, aStep, storedRuns } from '../../test/storedRuns.ts';
import { anotherSession, emptyDatabase } from '../../test/storedSession.ts';
import { analyticsRoutes } from './feature.ts';
import { SqliteAnalyticsRepository } from './repository.ts';
import { AnalyticsService } from './service.ts';

const TAGS = '/api/analytics/tags';
const askAbout = (database: Database) => featureApi(analyticsRoutes(new AnalyticsService(new SqliteAnalyticsRepository(database))));

const lasting = (seconds: number): Partial<Session> => ({ started_at: NOW, finished_at: later(NOW, seconds * 1000) });

function use(database: Database, session_id: string, tokens: readonly [input: number, output: number], total = ''): void {
  const counts = create(TokenCounts, { input_tokens: tokens[0], output_tokens: tokens[1] });
  const record = { session_id, provider: 'codex', account_id: 'default', model: 'x', counts, recorded_at: NOW };
  new SqliteTokenUsageRepository(database).recordUsage({ ...record, total_key: [total, ''] });
}

const NO_SESSIONS = {
  session_count: 0,
  completion_rate: null,
  median_duration_seconds: null,
  median_input_tokens: null,
  median_output_tokens: null,
  total_input_tokens: 0,
  total_output_tokens: 0,
  snapshot_ids: [],
};

it('compares the sessions of each tag', async () => {
  const database = storedUsage();
  const ask = askAbout(database);
  expect(await ask('GET', TAGS)).toEqual({ status: 200, body: ['after', 'before'] });
  expect(await ask('GET', `${TAGS}?tags=`)).toEqual({ status: 200, body: [] });
  expect(await ask('GET', `${TAGS}?tags=before,after,,unknown,before`)).toEqual({
    status: 200,
    body: [
      {
        tag: 'before',
        session_count: 2,
        completion_rate: 0.5,
        median_duration_seconds: 15,
        median_input_tokens: 17,
        median_output_tokens: 8,
        total_input_tokens: 34,
        total_output_tokens: 16,
        snapshot_ids: [ID],
      },
      {
        tag: 'after',
        session_count: 1,
        completion_rate: 0,
        median_duration_seconds: 20,
        median_input_tokens: 20,
        median_output_tokens: 10,
        total_input_tokens: 20,
        total_output_tokens: 10,
        snapshot_ids: [ID],
      },
      { tag: 'unknown', ...NO_SESSIONS },
    ],
  });
});

function storedUsage(): Database {
  const { database } = storedRuns();
  const sessions = new SqliteSessionRepository(database);
  database.run(sql`DELETE FROM sessions`);
  database.run(sql`DELETE FROM run_tags`);
  sessions.createSession(anotherSession(2, { state: 'completed', ...lasting(10) }), ['before']);
  sessions.createSession(anotherSession(3, { state: 'failed', error_message: 'It broke', ...lasting(20) }), ['before', 'after']);
  use(database, idOf(2), [10, 4]);
  use(database, idOf(2), [4, 2], 'next');
  use(database, idOf(3), [20, 10]);
  return database;
}

it('every session of a run has the tags of the run, and only finished ones have a duration', async () => {
  const { database, runs, sessions } = storedRuns();
  const snapshot = { id: idOf(0), kind: 'session', sha256: sha256Of('{"a":1}'), payload_json: '{"a":1}', created_at: NOW };
  database.run(sql`INSERT INTO config_snapshots ${inserted(snapshot)}`);
  runs.createRun(aRun(9), ['run']);
  sessions.createSession(aStep(2, 9, { state: 'completed', ...lasting(1.5) }));
  sessions.createSession(aStep(3, 9, { state: 'running', started_at: NOW, snapshot_id: idOf(0) }));
  sessions.createSession(aStep(4, 9, { state: 'completed', ...lasting(100) }));
  sessions.createSession(aStep(5, 9, { state: 'completed', ...lasting(9) }));
  use(database, idOf(4), [100, 7]);
  use(database, idOf(5), [9, 8]);
  const { body } = await askAbout(database)('GET', `${TAGS}?tags=run`);
  expect(body).toEqual([
    {
      tag: 'run',
      session_count: 4,
      completion_rate: 0.75,
      median_duration_seconds: 9,
      median_input_tokens: 4.5,
      median_output_tokens: 3.5,
      total_input_tokens: 109,
      total_output_tokens: 15,
      snapshot_ids: [idOf(0), ID],
    },
  ]);
});

it('a new database has no tags', async () => {
  expect(await askAbout(emptyDatabase())('GET', TAGS)).toEqual({ status: 200, body: [] });
});
