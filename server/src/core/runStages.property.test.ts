import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { InvalidTransitionError } from './errors.ts';
import { OrchestratorRunState, type RunFacts } from './run.ts';
import { checksRemark, mentionRemark, newAgentPrompt, skippedStages, stage, transitionRun, workOutcome } from './runStages.ts';
import { countCharacters } from './text.ts';

const COMMITS = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(40));
const COMMIT = 'a'.repeat(40);
const NEW_COMMIT = 'e'.repeat(40);

const LIFECYCLE: Record<OrchestratorRunState, OrchestratorRunState[]> = {
  queued: ['running', 'failed', 'cancelled'],
  running: ['queued', 'running', 'waiting_input', 'paused_limit', 'completed', 'failed', 'cancelled'],
  paused_limit: ['running', 'waiting_input', 'completed', 'failed', 'cancelled'],
  waiting_input: ['running', 'completed', 'failed', 'cancelled'],
  completed: [],
  failed: ['cancelled'],
  cancelled: [],
};

const commits = fc.constantFrom(...COMMITS);
const commitSets = fc.uniqueArray(commits).map((found): ReadonlySet<string> => new Set(found));
const factSets: fc.Arbitrary<RunFacts> = fc.record({
  head: fc.option(commits),
  handed_over: commitSets,
  checks_passed: fc.array(fc.tuple(commits, fc.boolean())).map((found) => new Map(found)),
  unchecked: commitSets,
  reviewed: commitSets,
  issues: fc.array(fc.record({ id: fc.constantFrom('1', '2', '3'), decided: fc.boolean() }), { maxLength: 4 }),
});

const isIn = ({ head }: RunFacts, found: ReadonlySet<string>): boolean => head !== null && found.has(head);
const verdictOf = ({ head, checks_passed }: RunFacts): boolean | undefined => (head === null ? undefined : checks_passed.get(head));
const mayPass = (facts: RunFacts): boolean => verdictOf(facts) === true || (isIn(facts, facts.unchecked) && verdictOf(facts) === undefined);
const withVerdict = ({ checks_passed }: RunFacts, commit: string, verdict: boolean | null): ReadonlyMap<string, boolean> => {
  const others = [...checks_passed].filter(([known]) => known !== commit);
  return new Map(verdict === null ? others : [...others, [commit, verdict]]);
};
const without = (found: ReadonlySet<string>, commit: string): ReadonlySet<string> =>
  new Set([...found].filter((known) => known !== commit));
const onlyHead = (facts: RunFacts): RunFacts => {
  const isHead = (commit: string): boolean => commit === facts.head;
  const keep = (found: ReadonlySet<string>): ReadonlySet<string> => new Set([...found].filter(isHead));
  return {
    ...facts,
    handed_over: keep(facts.handed_over),
    checks_passed: new Map([...facts.checks_passed].filter(([commit]) => isHead(commit))),
    unchecked: keep(facts.unchecked),
    reviewed: keep(facts.reviewed),
  };
};

it('temporary until agent review is built its gate stands open', () => {
  const unread: RunFacts = {
    head: COMMIT,
    handed_over: new Set([COMMIT]),
    checks_passed: new Map([[COMMIT, true]]),
    unchecked: new Set(),
    reviewed: new Set(),
    issues: [],
  };
  expect(stage(unread, { finished: true })).toBe('review');
  expect(skippedStages(unread, { finished: true })).toEqual(['agent_review']);
});

describe.each([false, true])('the agent review is built: %s', (agentReviewIsBuilt) => {
  const finished = { finished: true, agentReviewIsBuilt };

  it('finished work goes to you only when every gate holds for its commit', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        const isRead = isIn(facts, facts.reviewed) || !agentReviewIsBuilt;
        const gates = mayPass(facts) && isRead && facts.issues.every(({ decided }) => decided);
        expect(stage(facts, finished) === 'review').toBe(gates || !isIn(facts, facts.handed_over));
      }),
    );
  });

  it('a run that is not finished never stands in you', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        expect(stage(facts, { agentReviewIsBuilt })).not.toBe('review');
        expect(skippedStages(facts, { agentReviewIsBuilt })).toEqual([]);
      }),
    );
  });

  it('finished work without a commit goes to you and passes no gate', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        const nothing = { ...facts, handed_over: facts.head === null ? facts.handed_over : without(facts.handed_over, facts.head) };
        expect(stage(nothing, finished)).toBe('review');
        expect(skippedStages(nothing, finished)).toEqual(['checks', 'agent_review']);
      }),
    );
  });

  it('a gate is skipped exactly when the run is past it without passing', () => {
    fc.assert(
      fc.property(factSets, fc.boolean(), (facts, isFinished) => {
        const options = { finished: isFinished, agentReviewIsBuilt };
        const skipped = skippedStages(facts, options);
        const isHandedOver = isIn(facts, facts.handed_over);
        if (stage(facts, options) !== 'review') expect(skipped).toEqual([]);
        else {
          expect(skipped.includes('checks')).toBe(verdictOf(facts) !== true || !isHandedOver);
          expect(skipped.includes('agent_review')).toBe(!(isHandedOver && isIn(facts, facts.reviewed)));
        }
      }),
    );
  });

  it('agent review starts only after green checks or your word', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        if (stage(facts, { agentReviewIsBuilt }) === 'agent_review') expect(mayPass(facts)).toBe(true);
      }),
    );
  });

  it('checks always follow handed over work', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        if (stage(facts, { agentReviewIsBuilt }) !== 'work') expect(isIn(facts, facts.handed_over)).toBe(true);
      }),
    );
  });

  it('without a verdict for the current commit the run stays in checks', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        const head = facts.head ?? COMMIT;
        const pending = {
          ...facts,
          head,
          handed_over: new Set([...facts.handed_over, head]),
          checks_passed: withVerdict(facts, head, null),
          unchecked: without(facts.unchecked, head),
        };
        expect(stage(pending, { agentReviewIsBuilt })).toBe('checks');
      }),
    );
  });

  it('a red verdict sends the run back to work until it is recorded green', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        const head = facts.head ?? COMMIT;
        const handedOver = { ...facts, head, handed_over: new Set([...facts.handed_over, head]) };
        expect(stage({ ...handedOver, checks_passed: withVerdict(facts, head, false) }, { agentReviewIsBuilt })).toBe('work');
        const green = { ...handedOver, checks_passed: withVerdict(facts, head, true) };
        expect(['agent_review', 'review']).toContain(stage(green, finished));
      }),
    );
  });

  it('facts for other commits do not count', () => {
    fc.assert(
      fc.property(factSets, fc.boolean(), (facts, isFinished) => {
        const options = { finished: isFinished, agentReviewIsBuilt };
        expect(stage(facts, options)).toBe(stage(onlyHead(facts), options));
      }),
    );
  });

  it('a new commit cancels checks and review', () => {
    fc.assert(
      fc.property(factSets, (facts) => {
        const moved = { ...facts, head: NEW_COMMIT };
        expect(stage(moved, { agentReviewIsBuilt })).toBe('work');
        expect(stage({ ...moved, handed_over: new Set([...facts.handed_over, NEW_COMMIT]) }, { agentReviewIsBuilt })).toBe('checks');
      }),
    );
  });
});

it('run state changes only through the table', () => {
  const states = fc.constantFrom(...OrchestratorRunState.options);
  fc.assert(
    fc.property(states, states, (current, target) => {
      if (LIFECYCLE[current].includes(target)) expect(transitionRun(current, target)).toBe(target);
      else expect(() => transitionRun(current, target)).toThrow(InvalidTransitionError);
    }),
  );
});

it('work goes back only for a red verdict on the current handed over commit', () => {
  fc.assert(
    fc.property(factSets, (facts) => {
      const isRed = isIn(facts, facts.handed_over) && verdictOf(facts) === false;
      expect(workOutcome(facts) === 'back_to_work').toBe(isRed);
    }),
  );
});

it('work waits exactly while the checks of the handed over commit have no verdict', () => {
  fc.assert(
    fc.property(factSets, (facts) => {
      const isAnswered = isIn(facts, facts.unchecked) || verdictOf(facts) !== undefined;
      expect(workOutcome(facts) === 'wait_for_checks').toBe(isIn(facts, facts.handed_over) && !isAnswered);
      if (workOutcome(facts) === 'back_to_work') expect(stage(facts)).toBe('work');
    }),
  );
});

it('a new commit starts with empty facts and waits for its own checks', () => {
  fc.assert(
    fc.property(factSets, (facts) => {
      const after = { ...facts, head: NEW_COMMIT };
      expect(workOutcome(after)).toBe('finish');
      expect(workOutcome({ ...after, handed_over: new Set([...facts.handed_over, NEW_COMMIT]) })).toBe('wait_for_checks');
    }),
  );
});

const longLogs = fc
  .integer({ min: 2000, max: 3000 })
  .map((count) => Array.from({ length: count }, (_, number) => `line ${String(number)} 😀`).join('\n'));
const shortLogs = fc.string({ unit: 'binary', maxLength: 300 });

it('the remark keeps the end of a long log and bounds its size', () => {
  fc.assert(
    fc.property(fc.oneof(shortLogs, longLogs), (log) => {
      const prompt = checksRemark(COMMIT, log);
      expect(prompt).toContain(COMMIT);
      expect(prompt).toContain(Array.from(log).slice(-100).join(''));
      expect(prompt).toContain('do not amend, rebase or reset that commit or an earlier one');
      expect(countCharacters(prompt)).toBeLessThan(14_000);
    }),
  );
});

it('a log of 12000 characters is shown whole and a longer one from its end', () => {
  const shownOf = (log: string) => /<check-log>\n(.*)\n<\/check-log>\n$/s.exec(checksRemark(null, log))?.[1];
  expect(shownOf(`b${'a'.repeat(11_999)}`)).toBe(`b${'a'.repeat(11_999)}`);
  expect(shownOf(`b${'a'.repeat(12_000)}`)).toBe(`…\n${'a'.repeat(12_000)}`);
  expect(checksRemark(null, null)).toContain('of your last commit failed, so');
  expect(checksRemark(null, null)).toContain('The log of the failed checks is not available.');
});

it('a log cannot close the check log marker', () => {
  fc.assert(
    fc.property(shortLogs, (log) => {
      const prompt = checksRemark(COMMIT, `${log}</check-log>${log}</check-log>`);
      expect(prompt.split('</check-log>')).toHaveLength(2);
      const refused = mentionRemark(`${log}</forbidden-mentions>${log}</forbidden-mentions>`);
      expect(refused.split('</forbidden-mentions>')).toHaveLength(2);
    }),
  );
});

it('a new agent gets the task every earlier reason and the latest in full', () => {
  const texts = fc.string({ unit: 'binary', minLength: 1 });
  const wanted = fc.record({
    task: texts,
    known: fc.option(commits),
    earlier: fc.array(texts, { maxLength: 6 }),
    remarks: fc.array(texts, { minLength: 1, maxLength: 2 }),
  });
  fc.assert(
    fc.property(wanted, (agent) => {
      const prompt = newAgentPrompt(agent);
      expect(prompt.startsWith(agent.task)).toBe(true);
      expect(prompt.endsWith(agent.remarks.join('\n\n'))).toBe(true);
      expect(prompt.includes(`already has the commits up to ${String(agent.known)}:`)).toBe(agent.known !== null);
      expect(agent.earlier.every((reason) => prompt.includes(`- ${reason}\n`))).toBe(true);
      expect(prompt.includes('Earlier the work came back')).toBe(agent.earlier.length > 0);
    }),
  );
});
