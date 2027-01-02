import fc from 'fast-check';
import { expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { answerDesign, draftDesignAnswer } from './designQuestions';
import { designStatuses, openQuestions, waitsForYou, type Design } from './designs';
import { currentVersion, lastApproval, textOf } from './designText';

const AT = '2027-01-01 10:00';
const ASKING = INITIAL_DESIGNS.filter((design) => openQuestions(design).length > 0);

const round = fc.array(fc.constantFrom('', '  ', 'Yes', 'No,\nnot now'), { minLength: 2, maxLength: 2 });
const rounds = fc.array(round, { maxLength: 4 });
const anyAsking = fc
  .record({ design: fc.constantFrom(...ASKING), status: fc.constantFrom(...designStatuses) })
  .map(({ design, status }): Design => ({ ...design, status }));

function answerRound(design: Design, drafts: readonly string[]): Design {
  const drafted = openQuestions(design).reduce(
    (item, { question }, index) => draftDesignAnswer(item, question, drafts[index] ?? ''),
    design,
  );
  return answerDesign(drafted, 'auto', AT);
}

it('has at least one design with questions to try', () => {
  expect(ASKING).not.toHaveLength(0);
});

it('never loses or doubles a question, and approves only after the last answer', () => {
  fc.assert(
    fc.property(anyAsking, rounds, (first, all) => {
      const asked = openQuestions(first).map(({ question }) => question);
      let design = first;
      for (const drafts of all) {
        design = answerRound(design, drafts);
        const open = openQuestions(design).map(({ question }) => question);
        const answered = (design.answers ?? []).map(({ question }) => question);
        expect([...open, ...answered].sort()).toEqual([...asked].sort());
        for (const question of answered) expect(textOf(design)).toContain(question);
        if (open.length > 0) {
          expect(design.approvals).toEqual(first.approvals);
          expect(waitsForYou(design)).toBe(true);
        } else if (answered.length > 0) {
          expect(lastApproval(design)?.version).toBe(currentVersion(design));
          expect(design.status).not.toBe('design');
          expect(waitsForYou(design)).toBe(false);
        }
      }
    }),
  );
});
