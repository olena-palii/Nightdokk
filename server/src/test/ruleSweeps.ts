import type { Database } from '../database/database.ts';
import type { Outcome } from './orders.ts';
import { type Action, actionsIn, type Case, mayRepeat, SITUATION_NAMES, tryCase } from './sessionRules.ts';
import type { Call, Failure } from './turns.ts';

const OUTAGE = 10;

interface Share {
  readonly every: number;
  readonly from: number;
}

const ALL: Share = { every: 1, from: 0 };

export type Sweep = (tried: Case, newDatabase: () => Database, share?: Share) => Promise<void>;

const partOf = <T>(all: readonly T[], { every, from }: Share): T[] => all.filter((_, place) => place % every === from % every);

const startsAlone = (action: Action, situation: Case['situation']): boolean => situation !== 'new' || action === 'start';

export const ALONE: Case[] = SITUATION_NAMES.flatMap((situation) =>
  actionsIn(situation)
    .filter((action) => startsAlone(action, situation))
    .map((action) => ({ situation, actions: [action] })),
);

export const PAIRS: Case[] = SITUATION_NAMES.flatMap((situation) =>
  actionsIn(situation).flatMap((first) =>
    actionsIn(situation)
      .filter((second) => first !== second || mayRepeat(first))
      .map((second) => ({ situation, actions: [first, second] })),
  ),
);

export const PAIRS_IN_A_QUICK_ROUND: Case[] = PAIRS.filter(
  ({ situation, actions }) => ['new', 'running', 'waiting', 'done'].includes(situation) && actions.includes('background work'),
).map((pair) => ({ ...pair, isQuickRound: true }));

const refused = ({ call, number }: Call): Failure => ({ call, number, outcome: 'refused' });

export const everySwitch: Sweep = async (tried, newDatabase, { every, from } = ALL) => {
  for (let point = 1 + (from % every); ; point += every) {
    const { steps, calls } = await tryCase({ ...tried, switches: [point] }, newDatabase);
    for (const wait of calls.filter(({ call }) => call === 'wait')) {
      await tryCase({ ...tried, switches: [point], failures: [refused(wait)] }, newDatabase);
    }
    if (steps <= point) return;
  }
};

export const everyTwoSwitches: Sweep = async (tried, newDatabase) => {
  for (let first = 1; ; first += 1) {
    const { steps } = await tryCase({ ...tried, switches: [first] }, newDatabase);
    if (steps <= first) return;
    for (let second = first + 1; ; second += 1) {
      const both = await tryCase({ ...tried, switches: [first, second] }, newDatabase);
      if (both.steps <= second) break;
    }
  }
};

export const everyStop: Sweep = async (tried, newDatabase, { every, from } = ALL) => {
  for (let stopAt = 1 + (from % every); ; stopAt += every) {
    const { hasStopped } = await tryCase({ ...tried, stopAt }, newDatabase);
    await tryCase({ ...tried, stopAt, agentsFinishMeanwhile: true }, newDatabase);
    if (!hasStopped) return;
  }
};

const failuresOf = (call: Call): Failure[] =>
  call.call === 'start' ? [refused(call), { ...call, outcome: 'done but refused' }] : [refused(call)];
const manyFrom = (call: string, first: number, count: number): Failure[] =>
  Array.from({ length: count }, (_, more) => refused({ call, number: first + more }));

export const everyTwoFailures: Sweep = async (tried, newDatabase, share = ALL) => {
  const { calls } = await tryCase(tried, newDatabase);
  for (const call of new Set(calls.map((each) => each.call))) {
    await tryCase({ ...tried, failures: manyFrom(call, 1, OUTAGE) }, newDatabase);
  }
  for (const first of partOf(calls.flatMap(failuresOf), share)) {
    const after = await tryCase({ ...tried, failures: [first] }, newDatabase);
    const place = after.calls.findIndex(({ call, number }) => call === first.call && number === first.number);
    for (const second of partOf(after.calls.slice(place + 1).flatMap(failuresOf), share)) {
      await tryCase({ ...tried, failures: [first, second] }, newDatabase);
    }
  }
};

export const everyCutOffLog: Sweep = async (tried, newDatabase) => {
  const { calls } = await tryCase(tried, newDatabase);
  const reads = calls.filter(({ call }) => call === 'read a line');
  if (reads.length === 0) throw new Error('No log was read');
  for (const { call, number } of reads) {
    for (const count of [1, 2, 3]) await tryCase({ ...tried, failures: manyFrom(call, number, count) }, newDatabase);
  }
};

export const CALLS = [
  'create',
  'start',
  'list',
  'discard',
  'stop',
  'remove',
  'release',
  'ask podman',
  'read a line',
  'inspect',
  'create folders',
  'clone',
  'fetch',
  'write',
  'commit',
  'wait',
  'networks',
  'disk of the server',
  'disk of the node',
] as const;
export const OUTCOMES: readonly Outcome[] = ['refused', 'done but refused', 'lost', 'gone', 'cut off'];
