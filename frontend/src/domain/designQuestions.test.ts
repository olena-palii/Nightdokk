import { describe, expect, it } from 'vitest';
import { INITIAL_DESIGNS } from '@/mocks/designs';
import { answerDesign, draftDesignAnswer } from './designQuestions';
import { openQuestions, waitsForYou, type Design } from './designs';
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
  answerDesign(draftDesignAnswer(design, question, answer), 'auto', AT);

describe('answers to the questions of a design', () => {
  it('keeps the design waiting until every question has an answer', () => {
    const design = answered(asking(), FOLDER, 'It asks you');

    expect(openQuestions(design).map(({ question }) => question)).toEqual([READ]);
    expect(design.answers).toEqual([{ question: FOLDER, answer: 'It asks you', askedBy: 'lead-nightdokk', at: AT }]);
    expect(textOf(design)).toContain(`- ${FOLDER} It asks you`);
    expect(lastApproval(design)).toBeNull();
    expect(design.status).toBe('design');
    expect(waitsForYou(design)).toBe(true);
  });

  it('approves the design with all answers in its text, and starts the work', () => {
    const design = answered(answered(asking(), FOLDER, 'It asks you'), READ, 'No');

    expect(textOf(design)).toContain(`### Your answers\n\n- ${FOLDER} It asks you\n- ${READ} No`);
    expect(lastApproval(design)).toEqual({ version: currentVersion(design), at: AT });
    expect(design.status).toBe('in_progress');
    expect(design.history.at(-1)).toMatchObject({ from: 'design', to: 'in_progress', reason: 'Approved with your answers' });
    expect(waitsForYou(design)).toBe(false);
  });

  it('changes nothing when no answer is written', () => {
    const design = draftDesignAnswer(asking(), FOLDER, '   ');

    expect(answerDesign(design, 'auto', AT)).toBe(design);
  });

  it('asks nothing about a design that is cancelled or still an idea', () => {
    expect(openQuestions(asking())).toHaveLength(2);
    expect(openQuestions({ ...asking(), status: 'cancelled' })).toEqual([]);
    expect(openQuestions({ ...asking(), status: 'idea' })).toEqual([]);
  });
});
