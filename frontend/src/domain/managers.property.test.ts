import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  criterionDone,
  currentWave,
  logByDay,
  managerState,
  nameProblem,
  questionText,
  reviewFirst,
  settingsOf,
  splitAnswers,
  withDraft,
  withOwnModel,
  type LogEntry,
  type Manager,
  type ManagerProfile,
  type OpenQuestion,
} from './managers';
import { planWaves } from './planWaves';
import type { BoardColumn, BoardTask } from './types';

const task = (key: string, column: BoardColumn) => ({ key, work: { kind: 'human', column } }) as BoardTask;
const columns = fc.array(fc.constantFrom<BoardColumn>('backlog', 'doing', 'review', 'done'), { maxLength: 6 });

describe('the state of a manager', () => {
  it('needs you when any task is in review, and works only while none is', () => {
    fc.assert(
      fc.property(columns, (all) => {
        const tasks = all.map((column, index) => task(`A-${String(index)}`, column));
        const waves = planWaves([{ tasks: tasks.map(({ key }) => ({ ticket: key })) }], tasks, new Map());
        const state = managerState(waves);
        expect(state === 'needs_you').toBe(all.includes('review'));
        expect(state === 'working').toBe(all.includes('doing') && !all.includes('review'));
      }),
    );
  });
});

describe('a part of Done when', () => {
  it('is done when it is marked, or when its own proof is accepted', () => {
    const proof = { id: 'a', title: '', refs: '', claim: '', evidence: null };
    fc.assert(
      fc.property(fc.constantFrom('proven', 'review', 'missing'), fc.constantFrom('a', 'b'), (state, proofId) => {
        expect(criterionDone({ text: '', proofId }, [{ ...proof, state }])).toBe(proofId === 'a' && state === 'proven');
        expect(criterionDone({ text: '', done: true, proofId }, [{ ...proof, state }])).toBe(true);
      }),
    );
  });
});

describe('the settings of a manager', () => {
  it('keep the model and effort that its profile had when it started, and follow the profile in the rest', () => {
    const models = fc.constantFrom('claude-opus' as const, 'claude-sonnet' as const);
    const runs = fc.integer({ min: 1, max: 20 });
    fc.assert(
      fc.property(models, models, runs, runs, (before, after, fewRuns, manyRuns) => {
        const profile = { name: 'Lead', effort: 'low', whenRunAsks: 'answer', model: before, maxRuns: fewRuns } as ManagerProfile;
        const manager = withOwnModel({ profile: 'Lead', overrides: {} } as Manager, [profile]);
        const changed: ManagerProfile = { ...profile, model: after, effort: 'high', maxRuns: manyRuns, whenRunAsks: 'leave' };
        expect(settingsOf(manager, changed)).toEqual({ model: before, effort: 'low', maxRuns: manyRuns, whenRunAsks: 'leave' });
        const own = withOwnModel({ profile: 'Lead', overrides: { model: after } } as Manager, [profile]);
        expect(settingsOf(own, changed).model).toBe(after);
      }),
    );
  });

  it('are its own where it has them, and those of its profile in the rest', () => {
    const settings = fc.record({
      model: fc.constantFrom('claude-opus' as const, 'claude-sonnet' as const),
      effort: fc.constantFrom('low' as const, 'high' as const),
      maxRuns: fc.integer({ min: 1, max: 20 }),
      whenRunAsks: fc.constantFrom('answer' as const, 'leave' as const),
    });
    const keys = fc.uniqueArray(fc.constantFrom('model' as const, 'effort' as const, 'maxRuns' as const, 'whenRunAsks' as const));
    fc.assert(
      fc.property(settings, settings, keys, (profile, own, chosen) => {
        const overrides = Object.fromEntries(chosen.map((key) => [key, own[key]]));
        const result = settingsOf({ overrides }, profile);
        expect(Object.keys(result).sort()).toEqual(Object.keys(profile).sort());
        for (const key of Object.keys(profile) as (keyof typeof profile)[]) {
          expect(result[key]).toBe(chosen.includes(key) ? own[key] : profile[key]);
        }
      }),
    );
  });
});

describe('the current wave', () => {
  it('is the first one with unfinished work', () => {
    fc.assert(
      fc.property(fc.array(columns, { maxLength: 4 }), (all) => {
        const tasks = all.flatMap((wave, number) => wave.map((column, index) => task(`A-${String(number)}-${String(index)}`, column)));
        const planned = all.map((wave, number) => ({
          tasks: wave.map((_, index) => ({ ticket: `A-${String(number)}-${String(index)}` })),
        }));
        const first = all.findIndex((wave) => wave.some((column) => column !== 'done'));
        expect(currentWave(planWaves(planned, tasks, new Map()))?.number).toBe(first < 0 ? undefined : first + 1);
      }),
    );
  });
});

describe('proofs', () => {
  it('stand with the ones that wait for you first, and none is lost', () => {
    const states = ['review', 'missing', 'proven'] as const;
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...states)), (all) => {
        const proofs = all.map((state, index) => ({ id: String(index), state, title: '', refs: '', claim: '', evidence: null }));
        const shown = reviewFirst(proofs);
        expect(shown.map(({ id }) => id).sort()).toEqual(proofs.map(({ id }) => id).sort());
        const order = shown.map(({ state }) => states.indexOf(state));
        expect(order).toEqual([...order].sort((a, b) => a - b));
      }),
    );
  });
});

describe('logByDay', () => {
  it('keeps every entry once, newest first, in one group for each day', () => {
    const entry = fc.record({
      day: fc.constantFrom('2026-12-11', '2026-12-12', '2026-12-13'),
      time: fc.constantFrom('08:00', '09:30', '17:45'),
    });
    fc.assert(
      fc.property(fc.array(entry), (moments) => {
        const log = moments.map((moment, index): LogEntry => ({
          ...moment,
          id: String(index),
          by: '',
          kind: 'event',
          what: '',
          result: '',
        }));
        const groups = logByDay(log);
        const shown = groups.flatMap(({ entries }) => entries);
        expect(shown.map(({ id }) => id).sort()).toEqual(log.map(({ id }) => id).sort());
        const order = shown.map(({ day, time }) => `${day} ${time}`);
        expect(order).toEqual([...order].sort().reverse());
        expect(groups.map(({ day }) => day)).toEqual([...new Set(shown.map(({ day }) => day))]);
        for (const { day, entries } of groups) expect(entries.every((item) => item.day === day)).toBe(true);
      }),
    );
  });
});

describe('the name of a manager', () => {
  it('is refused when it is empty or belongs to another manager, however it is written', () => {
    const names = fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}$/), { minLength: 2 });
    fc.assert(
      fc.property(names, fc.stringMatching(/^ {0,3}$/), ([own = '', ...others], space) => {
        expect(nameProblem(`${space}${own}`, others)).toBeNull();
        expect(nameProblem(space, others)).not.toBeNull();
        for (const other of others) expect(nameProblem(`${space}${other.toUpperCase()}${space}`, others)).not.toBeNull();
      }),
    );
  });
});

describe('questions', () => {
  const questions = fc
    .array(fc.option(fc.constantFrom('A) One', ' Two ', '   ', ''), { nil: undefined }), { maxLength: 6 })
    .map((drafts) =>
      drafts.map((draft, index): OpenQuestion => ({ question: `Question ${String(index)}`, reason: '', options: [], draft })),
    );

  it('are either answered or still open, never both or lost', () => {
    fc.assert(
      fc.property(questions, (all) => {
        const { answers, open } = splitAnswers(all);
        expect([...answers, ...open].map(({ question }) => question).sort()).toEqual(all.map(({ question }) => question).sort());
        expect(open.every(({ draft = '' }) => draft.trim() === '')).toBe(true);
        for (const { question, answer } of answers) {
          expect(answer).toBe(all.find((item) => item.question === question)?.draft?.trim());
        }
      }),
    );
  });

  it('keep the drafts of the others when you write one answer', () => {
    fc.assert(
      fc.property(questions, fc.nat({ max: 5 }), (all, index) => {
        const name = `Question ${String(index)}`;
        const next = withDraft(all, name, 'New');
        expect(next.filter(({ question }) => question !== name)).toEqual(all.filter(({ question }) => question !== name));
        expect(next.filter(({ question }) => question === name).every(({ draft }) => draft === 'New')).toBe(true);
      }),
    );
  });

  it('name the options by letters', () => {
    expect(questionText({ question: 'Which?', reason: '', options: ['This', 'That'] })).toBe('Which?\nA) This\nB) That');
  });
});
