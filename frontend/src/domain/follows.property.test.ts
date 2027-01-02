import fc from 'fast-check';
import { expect, it } from 'vitest';
import { followKey, unfollow, type Follow } from './follows';

const id = fc.constantFrom('a', 'b', 'c');

const follow: fc.Arbitrary<Follow> = fc.oneof(
  id.map((runId): Follow => ({ kind: 'run', runId: `run-${runId}` })),
  id.map((key): Follow => ({ kind: 'ticket', key: `ND-${key}` })),
  id.map((managerId): Follow => ({ kind: 'manager', managerId })),
  id.map((boardId): Follow => ({ kind: 'board', boardId: `brd-${boardId}` })),
  fc.record({ kind: fc.constant('time' as const), when: id, note: id }),
);

it('takes out exactly what has the key, and keeps the order of the rest', () => {
  fc.assert(
    fc.property(fc.array(follow), follow, (follows, taken) => {
      const key = followKey(taken);
      const left = unfollow(follows, key);
      expect(left.map(followKey)).not.toContain(key);
      expect(left).toEqual(follows.filter((item) => followKey(item) !== key));
      expect(unfollow([...follows, taken], key)).toEqual(left);
    }),
  );
});
