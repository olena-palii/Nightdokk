import { describe, expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { answerDesign, draftDesignAnswer } from './designQuestions';
import { designState, openQuestions, type Design } from './designs';
import { currentVersion, lastApproval, textOf } from './designText';

const AT = '2027-01-01 10:00';
const FOLDER = 'What happens when an agent needs one more folder?';
const READ = 'May an agent read your other projects?';

function asking(): Design {
  const design = INITIAL_DESIGNS.find(({ id }) => id === 'design-34');
  if (!design) throw new Error('No design-34');
  return design;
}

const answered = (design: Design, question: string, answer: string) =>
  answerDesign(draftDesignAnswer(design, question, answer), 'auto', AT, false);

describe('answers to the questions of a design', () => {
  it('keeps the design waiting until every question has an answer', () => {
    const design = answered(asking(), FOLDER, 'It asks you');

    expect(openQuestions(design, false).map(({ question }) => question)).toEqual([READ]);
    expect(design.answers).toEqual([{ question: FOLDER, answer: 'It asks you', askedBy: 'lead-nightdokk', at: AT }]);
    expect(textOf(design)).toContain(`- ${FOLDER} It asks you`);
    expect(lastApproval(design)).toBeNull();
    expect(designState(design, false)).toBe('waiting');
  });

  it('approves the design with all answers in its text', () => {
    const design = answered(answered(asking(), FOLDER, 'It asks you'), READ, 'No');

    expect(textOf(design)).toContain(`### Your answers\n\n- ${FOLDER} It asks you\n- ${READ} No`);
    expect(lastApproval(design)).toEqual({ version: currentVersion(design), at: AT });
    expect(designState(design, false)).toBe('approved');
  });

  it('changes nothing when no answer is written', () => {
    const design = draftDesignAnswer(asking(), FOLDER, '   ');

    expect(answerDesign(design, 'auto', AT, false)).toBe(design);
  });

  it('asks nothing once the story of the design is done', () => {
    expect(openQuestions(asking(), false)).toHaveLength(2);
    expect(openQuestions(asking(), true)).toEqual([]);
  });
});
