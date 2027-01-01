import fc from 'fast-check';
import { expect, it } from 'vitest';
import type { TokenCounts } from '../core/usage.ts';
import { idOf, NOW } from '../test/samples.ts';
import { anotherSession, storedSession } from '../test/storedSession.ts';
import { SqliteSessionRepository } from './sessions.ts';
import { SqliteTokenUsageRepository } from './usage.ts';

const name = fc.constantFrom('a', 'b');
const count = fc.integer({ min: 0, max: 5 });
const counts = fc.record({ input_tokens: count, output_tokens: count, cache_read_tokens: count, cache_write_tokens: count });
const NOTHING: TokenCounts = { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 };

const joined = (one: TokenCounts, other: TokenCounts, join: (one: number, other: number) => number): TokenCounts => ({
  input_tokens: join(one.input_tokens, other.input_tokens),
  output_tokens: join(one.output_tokens, other.output_tokens),
  cache_read_tokens: join(one.cache_read_tokens, other.cache_read_tokens),
  cache_write_tokens: join(one.cache_write_tokens, other.cache_write_tokens),
});

it('whatever is reported, the highest total of each is recorded once', () => {
  const { database } = storedSession();
  const sessions = new SqliteSessionRepository(database);
  const usage = new SqliteTokenUsageRepository(database);
  let number = 1;
  fc.assert(
    fc.property(fc.array(fc.tuple(name, name, counts), { maxLength: 8 }), (reports) => {
      number += 1;
      const session_id = idOf(number);
      sessions.createSession(anotherSession(number));
      const highest = new Map<string, { model: string; total: TokenCounts }>();
      for (const [conversation, model, reported] of reports) {
        const fields = { session_id, provider: 'claude', account_id: 'default', recorded_at: NOW };
        const record = { ...fields, model, counts: reported, total_key: [conversation, model] as const };
        usage.recordUsage(record);
        expect(usage.recordUsage(record)).toBeNull();
        const before = highest.get(conversation + model)?.total ?? NOTHING;
        highest.set(conversation + model, { model, total: joined(before, reported, Math.max) });
      }
      const expected = new Map<string | null, TokenCounts>();
      for (const { model, total } of highest.values()) {
        if (Object.values(total).every((each) => each === 0)) continue;
        expected.set(
          model,
          joined(expected.get(model) ?? NOTHING, total, (one, other) => one + other),
        );
      }
      expect(usage.usageByModel(session_id)).toEqual(expected);
    }),
  );
});
