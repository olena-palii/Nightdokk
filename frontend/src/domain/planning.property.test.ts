import fc from 'fast-check';
import { expect, it } from 'vitest';
import { planArtifact, planMarkdown, questionTitle } from './planning';

const line = fc.string({ unit: fc.constantFrom('a', 'b', ' ', '#', '.', 'ї', '€', '🙂'), maxLength: 12 });
const text = fc.array(line, { maxLength: 4 }).map((lines) => lines.join('\n'));
const steps = fc.array(line, { maxLength: 6 });
const answers = fc.array(fc.record({ question: text, answer: line }), { maxLength: 4 });

it('titles a question with its first line only', () => {
  fc.assert(
    fc.property(text, (question) => {
      const title = questionTitle(question);
      expect(title).not.toContain('\n');
      expect(question === title || question.startsWith(`${title}\n`)).toBe(true);
      expect(questionTitle(title)).toBe(title);
    }),
  );
});

it('lists every step and every answer of a plan in order', () => {
  fc.assert(
    fc.property(steps, answers, (planSteps, planAnswers) => {
      const lines = planMarkdown({ steps: planSteps, answers: planAnswers }).split('\n');
      const expected = [
        ...planSteps.map((step, index) => `${String(index + 1)}. ${step}`),
        ...planAnswers.flatMap(({ question, answer }) => [`## ${questionTitle(question)}`, answer]),
      ];
      let from = 0;
      for (const wanted of expected) {
        const found = lines.indexOf(wanted, from);
        expect(found).toBeGreaterThanOrEqual(from);
        from = found + 1;
      }
    }),
  );
});

it('reports the size of the plan file in bytes of the text it holds', () => {
  fc.assert(
    fc.property(steps, answers, (planSteps, planAnswers) => {
      const artifact = planArtifact(planSteps, planAnswers);
      expect(artifact.size).toBe(`${String(new Blob([planMarkdown(artifact)]).size)} B`);
      expect(artifact.steps).toEqual(planSteps);
      expect(artifact.answers).toEqual(planAnswers);
    }),
  );
});
