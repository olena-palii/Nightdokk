import fc from 'fast-check';
import { expect, it } from 'vitest';
import { PAST_RUNS } from '@/mocks/pastRuns';
import { planArtifact, planMarkdown, questionTitle, withPlan } from './planning';
import type { Run, TaskPlan } from './types';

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

it('counts the wait for you from the last step of the plan', () => {
  const [seed] = PAST_RUNS as [Run, ...Run[]];
  const plan = fc.oneof(
    fc.record({ state: fc.constant('thinking' as const), answers }),
    fc.record({ state: fc.constant('question' as const), question: text, answers }),
    fc.record({ state: fc.constant('awaiting_approval' as const), steps, answers }),
  ) satisfies fc.Arbitrary<TaskPlan>;
  fc.assert(
    fc.property(plan, fc.nat(), (next, updatedMinAgo) => {
      const run = withPlan({ ...seed, updatedMinAgo }, next, '09:00:00');
      expect(run.updatedMinAgo).toBe(0);
      expect(run.status.state === 'waiting_input').toBe(next.state !== 'thinking');
    }),
  );
});
