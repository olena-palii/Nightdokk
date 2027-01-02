import type { Follow } from '@/domain/follows';
import { formatRoute, type PrototypeRoute } from '@/domain/route';

export const ADDED_FOLLOWS: Readonly<Record<string, readonly Follow[]>> = {
  'run-reliability': [
    { kind: 'run', runId: 'run-118' },
    { kind: 'ticket', key: 'GC-7' },
    { kind: 'time', when: 'In 2 hours', note: 'look at the checks of run-126 again' },
    { kind: 'time', when: 'Every morning at 9:00', note: 'read what is done' },
  ],
  'statement-import': [{ kind: 'manager', managerId: 'documentation' }],
  'lead-nightdokk': [
    { kind: 'board', boardId: 'brd-3' },
    { kind: 'board', boardId: 'brd-arch-1' },
    { kind: 'time', when: 'Every Monday at 9:00', note: 'sum up the last week' },
  ],
};

interface WakeEvent {
  text: string;
  href?: string;
}

const run = (runId: string, what: string): WakeEvent => ({
  text: `${runId} ${what}`,
  href: formatRoute({ page: 'run', runId, tab: null }),
});

const task = (boardId: string, taskId: string, text: string): WakeEvent => ({
  text,
  href: formatRoute({ page: 'boards', boardId, taskId }),
});

const open = (route: PrototypeRoute, text: string): WakeEvent => ({ text, href: formatRoute(route) });

export interface Wake {
  at: string;
  after?: 'your pause' | 'the limit reset';
  events: readonly WakeEvent[];
  reply: readonly [at: string, text: string];
}

export const WAKES: Readonly<Record<string, readonly Wake[]>> = {
  'run-reliability': [
    {
      at: '09:00',
      events: [
        { text: 'Every morning at 9:00: read what is done' },
        task('brd-small-nd', 'tsk-small-7', 'ND-74 is done'),
        task('brd-1', 'tsk-9', 'ND-14 is closed as Won’t do'),
        task('brd-1', 'tsk-4', 'ND-8 is opened again'),
      ],
      reply: ['09:02', 'I read what is done. **ND-8** is back in the backlog, so I moved nothing after it.'],
    },
    {
      at: '09:14',
      events: [run('run-104', 'asks a question'), run('run-118', 'stops at its token limit'), run('run-080', 'is merged')],
      reply: [
        '09:16',
        'I answered **run-104**: keep the old file names, so that saved links still work.\n\n**run-118** needs more tokens than I may give. I left that question for you.',
      ],
    },
  ],
  'statement-import': [
    {
      at: '08:00',
      after: 'your pause',
      events: [
        run('run-103', 'waits for your approval'),
        run('run-120', 'is cancelled'),
        open({ page: 'managers', managerId: 'documentation', tab: 'questions' }, 'Documentation asks a question'),
        { text: 'Every Friday at 7:00: check the amounts of the week' },
      ],
      reply: ['08:03', '**run-103** changes how money is read, so it waits for you. I checked the amounts of the week: they match.'],
    },
  ],
  'notification-chimes': [
    {
      at: '11:00',
      after: 'the limit reset',
      events: [run('run-122', 'asks a question'), run('run-108', 'fails')],
      reply: ['11:02', 'I started **run-108** again with more memory. The question of **run-122** needs you.'],
    },
  ],
  'lead-nightdokk': [
    {
      at: '09:20',
      events: [
        open({ page: 'managers', managerId: 'run-reliability', tab: 'questions' }, 'Run reliability asks a question'),
        run('run-093', 'fails'),
        open({ page: 'boards', boardId: 'brd-arch-1' }, 'Prototype v0.1 Spike: all its tasks are done'),
      ],
      reply: ['09:23', 'I answered **Run reliability**. **run-093** has no board manager, so I look at it myself.'],
    },
    {
      at: '09:40',
      events: [
        open({ page: 'boards', boardId: 'brd-3' }, 'Release v0.2: ND-67 became free through another board'),
        open({ page: 'boards', boardId: 'brd-3' }, 'Release v0.2: no task can go on'),
      ],
      reply: ['09:41', '**ND-67** is free, but the rest of the release waits. I changed nothing.'],
    },
  ],
};
