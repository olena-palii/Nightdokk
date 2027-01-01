import { read } from '../core/model.ts';
import type { LimitRepositoryPort, TokenUsageRepositoryPort } from '../core/repositories.ts';
import type { Time } from '../core/time.ts';
import { LimitWindow, TokenCounts, TokenUsage, type UsageRecord } from '../core/usage.ts';
import type { Database } from './database.ts';
import { assigned, columns, inserted, sql } from './sql.ts';

const COUNT_COLUMNS = columns(Object.keys(TokenCounts.unwrap().shape));
const USAGE_COLUMNS = columns(Object.keys(TokenUsage.unwrap().shape));
const LIMIT_COLUMNS = columns(Object.keys(LimitWindow.unwrap().shape));
const NO_TOKENS: TokenCounts = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 };

const isNothing = (counts: TokenCounts): boolean => Object.values(counts).every((count) => count === 0);

const combined = (one: TokenCounts, other: TokenCounts, combine: (one: number, other: number) => number): TokenCounts => ({
  input_tokens: combine(one.input_tokens, other.input_tokens),
  output_tokens: combine(one.output_tokens, other.output_tokens),
  cache_read_tokens: combine(one.cache_read_tokens, other.cache_read_tokens),
  cache_write_tokens: combine(one.cache_write_tokens, other.cache_write_tokens),
});

export class SqliteTokenUsageRepository implements TokenUsageRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  recordUsage({ total_key, counts, ...fields }: UsageRecord): TokenUsage | null {
    if (isNothing(counts)) return null;
    return this.#database.transaction(() => {
      const added = this.#addToTotal(fields.session_id, total_key, counts);
      if (isNothing(added)) return null;
      const row = this.#database.get(sql`INSERT INTO token_usage ${inserted({ ...fields, ...added })} RETURNING ${USAGE_COLUMNS}`);
      return read(TokenUsage, row);
    });
  }

  usageByModel(sessionId: string): Map<string | null, TokenCounts> {
    const rows = this.#database.all(sql`
      SELECT model, SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens,
        SUM(cache_read_tokens) AS cache_read_tokens, SUM(cache_write_tokens) AS cache_write_tokens
      FROM token_usage WHERE session_id = ${sessionId} GROUP BY model
    `);
    return new Map(rows.map(({ model, ...counts }) => [model === null ? null : String(model), read(TokenCounts, counts)]));
  }

  #addToTotal(session_id: string, [conversation_id, total_of]: UsageRecord['total_key'], counts: TokenCounts): TokenCounts {
    const row = this.#database.get(sql`
      SELECT ${COUNT_COLUMNS} FROM usage_totals
      WHERE session_id = ${session_id} AND conversation_id = ${conversation_id} AND total_of = ${total_of}
    `);
    const known = row === undefined ? NO_TOKENS : read(TokenCounts, row);
    const total = combined(known, counts, Math.max);
    this.#database.run(sql`
      INSERT INTO usage_totals ${inserted({ session_id, conversation_id, total_of, ...total })}
      ON CONFLICT (session_id, conversation_id, total_of) DO UPDATE SET ${assigned(total)}
    `);
    return combined(total, known, (now, before) => now - before);
  }
}

export class SqliteLimitRepository implements LimitRepositoryPort {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  upsertLimit(window: LimitWindow): void {
    this.#database.run(sql`
      INSERT INTO limit_windows ${inserted(window)}
      ON CONFLICT (provider, account_id, window_kind) DO UPDATE SET
        remaining_pct = excluded.remaining_pct, resets_at = excluded.resets_at,
        source = excluded.source, updated_at = excluded.updated_at
      WHERE excluded.updated_at > limit_windows.updated_at
        OR (excluded.updated_at = limit_windows.updated_at AND (
          excluded.source = 'rate_limit_signal' OR limit_windows.source != 'rate_limit_signal'
        ))
    `);
  }

  replaceTelemetry(provider: string, askedAt: Time, windows: readonly LimitWindow[]): void {
    this.#database.transaction(() => {
      this.#database.run(sql`
        DELETE FROM limit_windows
        WHERE provider = ${provider} AND source = 'provider_telemetry' AND updated_at < ${askedAt}
      `);
      for (const window of windows) this.upsertLimit(window);
    });
  }

  listLimits(): LimitWindow[] {
    return this.#database
      .all(sql`SELECT ${LIMIT_COLUMNS} FROM limit_windows ORDER BY provider, account_id, window_kind`)
      .map((row) => read(LimitWindow, row));
  }
}
