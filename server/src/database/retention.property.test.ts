import fc from 'fast-check';
import { expect, it } from 'vitest';
import { later } from '../core/time.ts';
import { ID, NOW } from '../test/samples.ts';
import { storedSession } from '../test/storedSession.ts';
import { SqliteEventRepository } from './events.ts';
import { SqliteRetentionRepository } from './retention.ts';

const DAY = 24 * 60 * 60 * 1000;
const silent = { info: () => undefined, warning: () => undefined, error: () => undefined };

it('event pruning uses a strict age boundary', () => {
  const { database } = storedSession();
  const events = new SqliteEventRepository(database);
  const retention = new SqliteRetentionRepository(database, silent);
  const cutoff = later(NOW, -90 * DAY);
  const offset = fc.oneof(fc.integer({ min: -2, max: 2 }), fc.integer({ min: -1_000_000, max: 1_000_000 }));
  fc.assert(
    fc.property(offset, (milliseconds) => {
      const event = events.appendEvent(ID, { kind: 'state_changed', payload: { state: 'running' } }, later(cutoff, milliseconds));
      retention.pruneEventsBefore(cutoff);
      expect(events.listEvents(ID).some(({ id }) => id === event.id)).toBe(milliseconds >= 0);
    }),
  );
});
