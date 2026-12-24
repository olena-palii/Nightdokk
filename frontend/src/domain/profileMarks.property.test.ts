import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  canDeprecate,
  canPrefer,
  deprecate,
  offeredProfiles,
  prefer,
  restore,
  unprefer,
  validMarks,
  type ProfileMarks,
} from './profileMarks';

type Action = { kind: 'prefer' | 'deprecate' | 'restore'; at: number } | { kind: 'unprefer' };

const action: fc.Arbitrary<Action> = fc.oneof(
  fc.record({ kind: fc.constantFrom('prefer', 'deprecate', 'restore'), at: fc.nat() }),
  fc.constant<Action>({ kind: 'unprefer' }),
);

function apply(names: readonly string[], marks: ProfileMarks, step: Action): ProfileMarks {
  if (step.kind === 'unprefer') return unprefer(marks);
  const name = names[step.at % names.length] ?? '';
  if (step.kind === 'prefer') return canPrefer(names, marks, name) ? prefer(names, marks, name) : marks;
  if (step.kind === 'deprecate') return canDeprecate(names, marks, name) ? deprecate(names, marks, name) : marks;
  return restore(marks, name);
}

it('keeps the marks valid and a profile to offer after any sequence of allowed changes', () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 6 }),
      fc.array(action, { maxLength: 30 }),
      (names, steps) => {
        let marks: ProfileMarks = { preferred: null, deprecated: [] };
        for (const step of steps) {
          marks = apply(names, marks, step);
          const offered = offeredProfiles(names, marks);
          expect(validMarks(names, marks)).toBe(true);
          expect(offered.length).toBe(names.length - marks.deprecated.length);
          expect(offered.some((name) => marks.deprecated.includes(name))).toBe(false);
          if (marks.preferred) expect(offered[0]).toBe(marks.preferred);
        }
      },
    ),
  );
});
