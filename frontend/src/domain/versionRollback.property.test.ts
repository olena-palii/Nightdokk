import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ChangeKind } from './updates';
import { changingBack, goingAway, repairedSince, rollbackWarning, warningBeforeUpdate, type RollbackWarning } from './versionRollback';

const brings = fc.uniqueArray(fc.constantFrom<ChangeKind>('page', 'code', 'migration', 'packages', 'image', 'start_scripts'));

const text = fc.stringMatching(/^[a-z ]{1,20}$/);

const warning: fc.Arbitrary<RollbackWarning> = fc.oneof(
  fc.constant<RollbackWarning>({ kind: 'none' }),
  text.map((what): RollbackWarning => ({ kind: 'hidden', what })),
  text.map((step): RollbackWarning => ({ kind: 'step', step })),
  text.map((why): RollbackWarning => ({ kind: 'impossible', why })),
);

describe('the rollback of an update', () => {
  it('never says that the database changes back, and always that agents go on', () => {
    fc.assert(
      fc.property(brings, (kinds) => {
        const sentence = changingBack(kinds);
        expect(sentence).not.toContain('database');
        expect(sentence.endsWith('Agents that work go on.')).toBe(true);
        expect(sentence.includes('back')).toBe(kinds.some((item) => item !== 'migration'));
      }),
    );
  });

  it('warns in the block for all but an unchanged database, and before the update only for a step or no way back', () => {
    fc.assert(
      fc.property(warning, (given) => {
        expect(rollbackWarning(given) === null).toBe(given.kind === 'none');
        expect(warningBeforeUpdate(given) !== null).toBe(given.kind === 'step' || given.kind === 'impossible');
      }),
    );
  });

  it('names how many changes go away', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 10_000 }), (count) => {
        expect(goingAway(count)).toContain(String(count));
      }),
    );
  });
});

describe('a repair after the rollback of an update', () => {
  const change = fc.constantFrom('h-1', 'h-2');

  it('is a change taken out since then, and no longer one after the change was brought back', () => {
    fc.assert(
      fc.property(fc.array(change), change, (earlier, target) => {
        const before = earlier.map((item, index) => ({ id: `old-${String(index)}`, target: item }));
        const taken = [...before, { id: 'out', target }];
        expect(repairedSince(before.length, before)).toBe(false);
        expect(repairedSince(before.length, taken)).toBe(true);
        expect(repairedSince(before.length, [...taken, { id: 'back', target: 'out' }])).toBe(false);
      }),
    );
  });
});
