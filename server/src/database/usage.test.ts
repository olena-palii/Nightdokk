import { expect, it } from 'vitest';
import { change } from '../core/model.ts';
import { later } from '../core/time.ts';
import { LimitWindow, type TokenCounts, type UsageRecord } from '../core/usage.ts';
import { ID, idOf, NOW } from '../test/samples.ts';
import { emptyDatabase, storedSession } from '../test/storedSession.ts';
import { isForeignKeyError } from './database.ts';
import { sql } from './sql.ts';
import { SqliteLimitRepository, SqliteTokenUsageRepository } from './usage.ts';

const counts = (input_tokens: number, output_tokens = 0, cache_read_tokens = 0, cache_write_tokens = 0): TokenCounts => ({
  input_tokens,
  output_tokens,
  cache_read_tokens,
  cache_write_tokens,
});

const record = (model: string | null, added: TokenCounts, total_key: UsageRecord['total_key'] = ['', '']): UsageRecord => ({
  session_id: ID,
  provider: 'codex',
  account_id: 'default',
  model,
  counts: added,
  recorded_at: NOW,
  total_key,
});

const answer = LimitWindow.parse({
  provider: 'claude',
  account_id: 'default',
  window_kind: '5h',
  remaining_pct: 80,
  source: 'provider_telemetry',
  updated_at: NOW,
});

it('token aggregation', () => {
  const usage = new SqliteTokenUsageRepository(storedSession().database);
  usage.recordUsage(record('x', counts(5, 2, 1, 3)));
  usage.recordUsage(record('x', counts(7, 4, 2, 1), ['next', '']));
  usage.recordUsage(record('y', counts(1), ['other', '']));
  expect(usage.usageByModel(ID)).toEqual(
    new Map([
      ['x', counts(12, 6, 3, 4)],
      ['y', counts(1)],
    ]),
  );
  expect(usage.usageByModel(idOf(9))).toEqual(new Map());
});

it('only what is new in a total is recorded, and nothing when nothing is new', () => {
  const { database } = storedSession();
  const usage = new SqliteTokenUsageRepository(database);
  const key = ['conversation', 'x'] as const;
  expect(usage.recordUsage(record('x', counts(0), key))).toBeNull();
  expect(database.all(sql`SELECT total_of FROM usage_totals`)).toEqual([]);
  const first = usage.recordUsage(record('x', counts(10, 5), key));
  const second = usage.recordUsage(record('x', counts(12, 4, 1), key));
  expect(usage.recordUsage(record('x', counts(12, 5), key))).toBeNull();
  const { total_key, counts: reported, ...fields } = record('x', counts(10, 5), key);
  expect([total_key, first]).toEqual([key, { ...fields, ...reported, id: first?.id }]);
  expect(second).toMatchObject(counts(2, 0, 1));
  expect(database.all(sql`SELECT id FROM token_usage`)).toHaveLength(2);
});

it('usage without a model is kept apart, needs its session and goes with it', () => {
  const { database } = storedSession();
  const usage = new SqliteTokenUsageRepository(database);
  const known = usage.recordUsage(record('x', counts(5, 2)));
  const unknown = usage.recordUsage(record(null, counts(1, 2), ['first', '']));
  usage.recordUsage(record(null, counts(2, 4), ['next', '']));
  expect(unknown?.model).toBeNull();
  expect(unknown?.id).toBeGreaterThan(known?.id ?? Infinity);
  expect(usage.usageByModel(ID)).toEqual(
    new Map([
      ['x', counts(5, 2)],
      [null, counts(3, 6)],
    ]),
  );
  const lost = () => usage.recordUsage({ ...record(null, counts(1, 1)), session_id: idOf(9) });
  expect(lost).toThrow(expect.toSatisfy(isForeignKeyError));
  database.run(sql`DELETE FROM sessions WHERE id = ${ID}`);
  expect(usage.usageByModel(ID)).toEqual(new Map());
  expect(database.all(sql`SELECT session_id FROM usage_totals`)).toEqual([]);
});

it('a total is not saved when its usage cannot be saved', () => {
  const { database } = storedSession();
  const usage = new SqliteTokenUsageRepository(database);
  database.runScript("CREATE TRIGGER full BEFORE INSERT ON token_usage BEGIN SELECT RAISE(ABORT, 'full'); END");
  expect(() => usage.recordUsage(record('x', counts(5)))).toThrow('full');
  database.runScript('DROP TRIGGER full');
  expect(usage.recordUsage(record('x', counts(5)))).toMatchObject(counts(5));
});

it('limit upsert', () => {
  const limits = new SqliteLimitRepository(emptyDatabase());
  const updated = change(LimitWindow, answer, { remaining_pct: 40, resets_at: later(NOW, 1000) });
  limits.upsertLimit(answer);
  limits.upsertLimit(updated);
  expect(limits.listLimits()).toEqual([updated]);
});

it('at the same time a refusal wins over an answer, whichever comes first', () => {
  const refusal = change(LimitWindow, answer, { remaining_pct: 0, source: 'rate_limit_signal' });
  for (const order of [
    [answer, refusal],
    [refusal, answer],
  ]) {
    const limits = new SqliteLimitRepository(emptyDatabase());
    for (const window of order) limits.upsertLimit(window);
    expect(limits.listLimits()).toEqual([refusal]);
  }
  const newer = change(LimitWindow, refusal, { resets_at: later(NOW, 1000) });
  const limits = new SqliteLimitRepository(emptyDatabase());
  limits.upsertLimit(refusal);
  limits.upsertLimit(newer);
  expect(limits.listLimits()).toEqual([newer]);
});

it.each([0, 400])('limits within one second are ordered by time, %i ms after it began', (earlier) => {
  const limits = new SqliteLimitRepository(emptyDatabase());
  const asked = later(NOW, earlier);
  const told = change(LimitWindow, answer, { updated_at: asked });
  const after = later(asked, 500);
  const refusal = change(LimitWindow, told, { remaining_pct: 0, source: 'rate_limit_signal', updated_at: after });
  limits.upsertLimit(refusal);
  limits.replaceTelemetry('claude', asked, [told]);
  expect(limits.listLimits()).toEqual([refusal]);

  const newer = change(LimitWindow, told, { window_kind: '7d', updated_at: after });
  limits.upsertLimit(newer);
  limits.replaceTelemetry('claude', asked, []);
  expect(limits.listLimits()).toEqual([refusal, newer]);
  limits.replaceTelemetry('claude', after, []);
  expect(limits.listLimits()).toEqual([refusal, newer]);
  limits.replaceTelemetry('claude', later(after, 1), []);
  expect(limits.listLimits()).toEqual([refusal]);
});

it('the answer of one provider leaves the limits of the others, and they come in order', () => {
  const limits = new SqliteLimitRepository(emptyDatabase());
  const windows = (['codex', 'claude'] as const).flatMap((provider) =>
    (['7d', '5h'] as const).map((window_kind) => change(LimitWindow, answer, { provider, window_kind })),
  );
  for (const window of windows) limits.upsertLimit(window);
  const asked = later(NOW, 1);
  const told = change(LimitWindow, answer, { remaining_pct: 10, updated_at: asked });
  limits.replaceTelemetry('claude', asked, [told]);
  expect(limits.listLimits()).toEqual([told, windows[1], windows[0]]);
});
