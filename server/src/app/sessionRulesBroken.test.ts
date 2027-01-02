import { afterEach, expect, it, vi } from 'vitest';
import { InvalidValueError } from '../core/errors.ts';
import type { Executors } from '../core/executor.ts';
import { ForbiddenPhrases } from '../core/forbidden.ts';
import { Lock, type LockKind } from '../core/lock.ts';
import { SqliteActionRepository } from '../database/actions.ts';
import { SqliteSessionRepository } from '../database/sessions.ts';
import { PretendContainers } from '../test/pretendContainers.ts';
import { pretendProvider } from '../test/pretendProvider.ts';
import { emptyDatabases } from '../test/rulesWorld.ts';
import { everyCutOffLog, everyStop, everySwitch, everyTwoFailures, everyTwoSwitches, type Sweep } from '../test/ruleSweeps.ts';
import { aSession } from '../test/samples.ts';
import type { Case } from '../test/sessionRules.ts';
import { ContainerCleanup } from './containerCleanup.ts';
import { SessionContainers } from './containers.ts';
import { FailedStarts } from './failedStarts.ts';
import { LogReaders } from './logReaders.ts';
import { NodeWatch } from './nodeWatch.ts';
import { SessionRecovery } from './sessionRecovery.ts';
import { SessionService } from './sessionService.ts';
import { SessionStates } from './sessionStates.ts';
import { WaitingActions } from './waitingActions.ts';

vi.mock('./forbiddenList.ts', () => ({
  readForbiddenPhrases: () => Promise.resolve(ForbiddenPhrases.from(null)),
  readForbiddenMessage: () => Promise.resolve(''),
}));
afterEach(() => void vi.restoreAllMocks());

interface Break {
  readonly name: string;
  readonly change: () => unknown;
  readonly sweep: Sweep;
  readonly tried: Case;
  readonly found: string;
}

const nothing = (): undefined => undefined;
const nothingLater = (): Promise<void> => Promise.resolve();

type Method = (this: unknown, ...asked: never[]) => unknown;

function around(owner: object, name: string, change: (original: Method) => Method): void {
  const original = Reflect.get(owner, name) as Method;
  vi.spyOn(owner as Record<string, Method>, name).mockImplementation(change(original));
}

const failInsteadOfCompleting = (): void =>
  around(
    SessionStates.prototype,
    'move',
    (move) =>
      function (session, wanted, reason) {
        return move.call(this, session, (wanted === 'completed' ? 'failed' : wanted) as never, reason);
      },
  );

const neverEndATurn = (): void =>
  around(
    Lock.prototype,
    'hold',
    (hold) =>
      function (work: never, options) {
        const isOfASession = (this as Lock).kind === 'session';
        const endless = async (): Promise<unknown> => {
          await (work as () => unknown)();
          return new Promise(nothing);
        };
        return hold.call(this, isOfASession ? (endless as never) : work, options);
      },
  );

const waitForNobody = (kind: LockKind) => (): void =>
  around(
    Lock.prototype,
    'hold',
    (hold) =>
      function (work: never, options) {
        return (this as Lock).kind === kind ? Promise.resolve().then(work) : hold.call(this, work, options);
      },
  );

function missTheLimit(): void {
  const parse = pretendProvider.parseStreamLine.bind(pretendProvider);
  vi.spyOn(pretendProvider, 'parseStreamLine').mockImplementation((line) => parse(line).filter(({ kind }) => kind !== 'rate_limit'));
}

function countAnErrorAsOutput(): void {
  const parse = pretendProvider.parseStreamLine.bind(pretendProvider);
  vi.spyOn(pretendProvider, 'parseStreamLine').mockImplementation((line) =>
    line.startsWith('Error:') ? [{ kind: 'tool_result', count: 1 }] : parse(line),
  );
}

const callEveryContainerStarted = (): void =>
  around(
    PretendContainers.prototype,
    'executors',
    (executors) =>
      function () {
        const found = executors.call(this) as Executors;
        return {
          of: (node: string) => {
            const { containers, ...others } = found.of(node);
            const list = async () => (await containers.list()).map((found) => ({ ...found, started: true }));
            return { ...others, containers: { ...containers, list } };
          },
        };
      },
  );

function endWithoutASecondLook(): void {
  let firstLook: unknown = null;
  let saved: unknown = null;
  around(
    SqliteActionRepository.prototype,
    'saveEnding',
    (save) =>
      function (...asked) {
        saved = asked[2];
        return save.apply(this, asked);
      },
  );
  around(SqliteActionRepository.prototype, 'waitingEnding', () => () => saved);
  around(
    SessionContainers.prototype,
    'stopAll',
    (stopAll) =>
      async function (...asked) {
        await stopAll.apply(this, asked);
        if (asked.length > 1) firstLook = asked[0];
      },
  );
  around(
    SqliteSessionRepository.prototype,
    'getSession',
    (getSession) =>
      function (...asked) {
        const session = firstLook ?? getSession.apply(this, asked);
        firstLook = null;
        return session;
      },
  );
}

const START: Case = { situation: 'new', actions: ['start'] };

const BREAKS: readonly Break[] = [
  {
    name: 'every reply is refused',
    change: () => vi.spyOn(SessionService.prototype, 'reply').mockRejectedValue(new InvalidValueError('refused')),
    sweep: everySwitch,
    tried: { situation: 'waiting', actions: ['reply'] },
    found: 'healthy work is accepted',
  },
  {
    name: 'a finished task is not completed',
    change: failInsteadOfCompleting,
    sweep: everySwitch,
    tried: { situation: 'running', actions: ['reply', 'read log'] },
    found: 'a healthy session ends well',
  },
  {
    name: 'a cancel is answered but not saved',
    change: () => vi.spyOn(SqliteActionRepository.prototype, 'saveClosing').mockImplementation(nothing),
    sweep: everySwitch,
    tried: { situation: 'running', actions: ['cancel', 'read log'] },
    found: 'a cancel was answered and forgotten',
  },
  {
    name: 'a restart forgets the cancel',
    change: () => vi.spyOn(WaitingActions.prototype, 'carryOutWaiting').mockImplementation(nothing),
    sweep: everyStop,
    tried: { situation: 'running', actions: ['cancel'] },
    found: 'a session stays for ever',
  },
  {
    name: 'an ending forgets the cancel',
    change: endWithoutASecondLook,
    sweep: everyTwoSwitches,
    tried: { situation: 'running', actions: ['read log', 'cancel'] },
    found: 'moved on while a cancel or an archive waited',
  },
  {
    name: 'a start does not wait for a cancel',
    change: waitForNobody('session'),
    sweep: everySwitch,
    tried: { situation: 'new', actions: ['start', 'cancel'] },
    found: 'moved from cancelled',
  },
  {
    name: 'a turn is never over',
    change: neverEndATurn,
    sweep: everySwitch,
    tried: { situation: 'new', actions: ['start', 'cancel'] },
    found: 'All wait for ever',
  },
  {
    name: 'a cancel leaves the container',
    change: () => vi.spyOn(SessionContainers.prototype, 'stopAll').mockImplementation(nothingLater),
    sweep: everySwitch,
    tried: { situation: 'running', actions: ['cancel'] },
    found: 'a cancelled session still runs',
  },
  {
    name: 'a second reply does not wait',
    change: waitForNobody('other'),
    sweep: everySwitch,
    tried: { situation: 'waiting', actions: ['reply', 'reply'] },
    found: 'one question accepted two answers',
  },
  {
    name: 'the background stops a needed container',
    change: () =>
      vi.spyOn(SessionContainers.prototype, 'stopUnneeded').mockImplementation(function (this: SessionContainers, session) {
        return this.stopAll(session);
      }),
    sweep: everySwitch,
    tried: { situation: 'running', actions: ['read log', 'background work'] },
    found: 'a healthy session ends well',
  },
  {
    name: 'a failed start is not saved again',
    change: () => vi.spyOn(FailedStarts.prototype, 'saveAgain').mockImplementation(nothingLater),
    sweep: everyTwoFailures,
    tried: START,
    found: 'a session stays for ever',
  },
  {
    name: 'a missing reader is not started again',
    change: () => vi.spyOn(LogReaders.prototype, 'startMissing').mockImplementation(nothingLater),
    sweep: everyStop,
    tried: START,
    found: 'a session stays for ever',
  },
  {
    name: 'a pause has no end',
    change: () => vi.spyOn(SessionService.prototype, 'resumeLimit').mockResolvedValue(aSession()),
    sweep: everySwitch,
    tried: { situation: 'paused', actions: ['background work'] },
    found: 'a session stays for ever',
  },
  {
    name: 'a limit is missed',
    change: missTheLimit,
    sweep: everyStop,
    tried: { ...START, output: { lines: ['id', 'quota'], exitCode: 0 } },
    found: 'a limit of the agent was lost',
  },
  {
    name: 'an error of Podman counts as output',
    change: countAnErrorAsOutput,
    sweep: everyCutOffLog,
    tried: { ...START, output: { lines: ['id', 'wait'], exitCode: 0 } },
    found: 'a question of the agent was lost',
  },
  {
    name: 'a restart does not look for sessions',
    change: () => vi.spyOn(SessionRecovery.prototype, 'recover').mockImplementation(nothingLater),
    sweep: everyStop,
    tried: START,
    found: 'a session stays for ever',
  },
  {
    name: 'nothing waits for the recovery',
    change: () => vi.spyOn(NodeWatch.prototype, 'isRecovered').mockReturnValue(true),
    sweep: everyStop,
    tried: START,
    found: 'a session stays for ever',
  },
  {
    name: 'a leftover container is not stopped',
    change: () => vi.spyOn(ContainerCleanup.prototype, 'stopUnneeded').mockImplementation(nothingLater),
    sweep: everyStop,
    tried: { situation: 'waiting', actions: ['reply'] },
    found: 'a container is left',
  },
  {
    name: 'a restart follows a container that never started',
    change: callEveryContainerStarted,
    sweep: everyStop,
    tried: START,
    found: 'a session that never ran stopped at work',
  },
];

it.each(BREAKS)('broken code breaks a rule: $name', { timeout: 60_000 }, async ({ change, sweep, tried, found }) => {
  change();
  await expect(sweep(tried, emptyDatabases())).rejects.toThrow(found);
});
