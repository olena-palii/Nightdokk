import fc from 'fast-check';
import { expect, it } from 'vitest';
import { change, create } from './model.ts';
import { RemoteProblem, RunPullRequest, Verdict } from './pullRequests.ts';
import { requestQuestion } from './requestQuestions.ts';
import { OrchestratorRunState, type RunFacts } from './run.ts';

const COMMIT = 'a'.repeat(40);
const going = fc.constantFrom('running' as const, 'waiting_input' as const);
const requests = fc
  .record({
    commit: fc.constantFrom(null, COMMIT, 'b'.repeat(40)),
    judgement: fc.option(fc.record({ verdict: fc.constantFrom(...Verdict.options) })),
    problem: fc.option(fc.constantFrom(...RemoteProblem.options)),
  })
  .map((fields) => create(RunPullRequest, fields));
const factSets = fc
  .record({ passed: fc.constantFrom(null, true, false), isUnchecked: fc.boolean() })
  .map(({ passed, isUnchecked }): RunFacts => ({
    head: COMMIT,
    handed_over: new Set(),
    checks_passed: new Map(passed === null ? [] : [[COMMIT, passed]]),
    unchecked: new Set(isUnchecked ? [COMMIT] : []),
    reviewed: new Set(),
    issues: [],
  }));

it('only a run that goes on asks', () => {
  fc.assert(
    fc.property(requests, factSets, fc.constantFrom(...OrchestratorRunState.options), (request, facts, run) => {
      if (requestQuestion(request, facts, run) !== null) expect(['running', 'waiting_input']).toContain(run);
    }),
  );
});

it('a problem asks unless it goes away by itself', () => {
  fc.assert(
    fc.property(requests, factSets, going, (request, facts, run) => {
      const question = requestQuestion(request, facts, run);
      if (request.problem === 'unreachable' || request.problem === 'local_git') {
        expect(question).toBe(requestQuestion(change(RunPullRequest, request, { problem: null }), facts, run));
      } else if (request.problem !== null) expect(question).toBe(request.problem);
    }),
  );
});

it('checks are asked about only for the newest commit without an answer', () => {
  fc.assert(
    fc.property(requests, factSets, going, (request, facts, run) => {
      const question = requestQuestion(change(RunPullRequest, request, { problem: null }), facts, run);
      const verdict = request.judgement?.verdict ?? null;
      const isNewest = request.commit === COMMIT;
      const isOpen = isNewest && facts.unchecked.size === 0 && facts.checks_passed.size === 0;
      if (verdict === 'other_head') expect(question).toBe(isNewest ? verdict : null);
      else if (verdict !== null && ['broken', 'no_checks', 'silent'].includes(verdict)) expect(question).toBe(isOpen ? verdict : null);
      else expect(question).toBeNull();
    }),
  );
});
