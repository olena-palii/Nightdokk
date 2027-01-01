import fc from 'fast-check';
import { expect, it } from 'vitest';
import { NOW } from '../test/samples.ts';
import { Ending, kindOf } from './endings.ts';
import { create, readJson } from './model.ts';
import { StopKind } from './session.ts';
import { later } from './time.ts';

const KINDS = { waiting_input: 'end', completed: 'end', paused_limit: 'pause', failed: 'failure' } as const;

it('a saved ending is read back unchanged', () => {
  const endings = fc.record({
    state: fc.constantFrom(...Ending.unwrap().shape.state.options),
    error: fc.option(fc.string()),
    stop: fc.option(fc.constantFrom(...StopKind.options)),
    paused: fc.option(fc.record({ resume_at: fc.integer({ min: 0, max: 1e12 }).map((passed) => later(NOW, passed)) })),
    question_id: fc.option(fc.integer({ min: 1 })),
  });
  fc.assert(
    fc.property(endings, (fields) => {
      const ending = create(Ending, fields);
      const found = readJson(Ending, JSON.stringify(ending));
      expect(found).toEqual(fields);
      expect(kindOf(found)).toBe(KINDS[fields.state]);
    }),
  );
});
