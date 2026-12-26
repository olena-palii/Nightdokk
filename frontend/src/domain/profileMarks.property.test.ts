import fc from 'fast-check';
import { expect, it } from 'vitest';
import { deprecate, hasNoMark, offeredProfiles, restore, setDefault, validMarks, type ProfileMarks } from './profileMarks';

const action = fc.record({ kind: fc.constantFrom('setDefault', 'deprecate', 'restore'), at: fc.nat() });

function apply(names: readonly string[], marks: ProfileMarks, step: { kind: string; at: number }): ProfileMarks {
  const name = names[step.at % names.length] ?? '';
  if (step.kind === 'restore') return restore(marks, name);
  if (!hasNoMark(names, marks, name)) return marks;
  return step.kind === 'setDefault' ? setDefault(names, marks, name) : deprecate(names, marks, name);
}

it('keeps one default that is offered first after any sequence of allowed changes', () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.string({ minLength: 1 }), { minLength: 1, maxLength: 6 }),
      fc.array(action, { maxLength: 30 }),
      (names, steps) => {
        let marks: ProfileMarks = { default: names[0] ?? '', deprecated: [] };
        for (const step of steps) {
          marks = apply(names, marks, step);
          const offered = offeredProfiles(names, marks);
          expect(validMarks(names, marks)).toBe(true);
          expect(offered[0]).toBe(marks.default);
          expect([...offered, ...marks.deprecated].sort()).toEqual([...names].sort());
        }
      },
    ),
  );
});
