import { runIdsOf } from '@/domain/tasks';
import { act, render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { statusReasons } from '@/domain/statusReason';
import { ticketBook } from '@/domain/ticketBook';
import { useBoardsStore } from '@/store/boards';
import { useIssuesStore } from '@/store/issues';
import { useRunsStore } from '@/store/runs';
import { PrototypeStoreProvider } from '@/prototype/store';

function useTaskSlices() {
  return { ...useBoardsStore(), ...useIssuesStore(), ...useRunsStore() };
}

type TaskSlices = ReturnType<typeof useTaskSlices>;

function renderStore() {
  const current: { store: TaskSlices | null } = { store: null };
  function Probe() {
    current.store = useTaskSlices();
    return null;
  }
  render(
    <PrototypeStoreProvider>
      <Probe />
    </PrototypeStoreProvider>,
  );
  const store = () => {
    if (!current.store) throw new Error('The store is not rendered');
    return current.store;
  };
  return store;
}

const runOfTask = (store: TaskSlices, taskId: string) => {
  const work = store.tasks.find((task) => task.id === taskId)?.work;
  return work?.kind === 'agent' ? store.runs.find((run) => run.id === work.runId) : undefined;
};

it('approves no plan while the agent still thinks or waits for an answer', () => {
  const store = renderStore();
  const [thinking, asking] = [runOfTask(store(), 'tsk-24'), runOfTask(store(), 'tsk-25')];
  if (!thinking || !asking) throw new Error('The mocks need two runs without a finished plan');
  act(() => {
    store().approvePlan(thinking.id);
    store().approvePlan(asking.id);
  });
  expect(runOfTask(store(), 'tsk-24')?.planning?.state).toBe('thinking');
  expect(runOfTask(store(), 'tsk-25')?.planning?.state).toBe('question');
});

it('queues a planned run without the skipped stage once you approve its plan', () => {
  const store = renderStore();
  const started = runOfTask(store(), 'tsk-25');
  if (!started) throw new Error('The task has no run');
  expect(started.status).toEqual({ state: 'waiting_input', reason: 'question' });
  expect(started.stage).toBe('reproduce');
  act(() => store().replyToRun(started.id, 'B) Feature'));
  act(() => store().replyToRun(started.id, 'A) Automated tests only'));
  act(() => store().approvePlan(started.id));
  const approved = runOfTask(store(), 'tsk-25');
  expect(approved?.planning).toBeUndefined();
  expect(approved?.status.state).toBe('queued');
  expect(approved?.stage).toBe('implement');
  expect(approved?.skippedStages).toEqual(['reproduce']);
});

it('reports every step of the plan and keeps its questions and your replies in the history of the run', () => {
  const store = renderStore();
  const runId = runOfTask(store(), 'tsk-25')?.id ?? '';
  const report = () => runOfTask(store(), 'tsk-25')?.report;
  expect(report()).toBe('I need an answer from you before I can write the plan.');
  act(() => store().replyToRun(runId, 'B) Feature'));
  act(() => store().replyToRun(runId, 'A) Automated tests only'));
  expect(report()).toBe('The plan is ready. I start when you approve it.');
  act(() => store().approvePlan(runId));
  expect(report()).toBe('You approved the plan. I start as soon as an agent is free.');
  expect(runOfTask(store(), 'tsk-25')?.events.map(({ kind }) => kind)).toEqual(['ask', 'reply', 'ask', 'reply']);
});

it('keeps everything about a ticket when its type changes there and back', () => {
  const store = renderStore();
  const ticket = (id: string) => [...store().tasks, ...store().stories].find((item) => item.id === id);
  for (const [id, type, back] of [
    ['tsk-4', 'story', 'task'],
    ['st-1', 'bug', 'story'],
  ] as const) {
    const before = ticket(id);
    act(() => store().setTicketType(id, type));
    expect(ticket(id)).toEqual({ ...before, type });
    act(() => store().setTicketType(id, back));
    expect(ticket(id)).toEqual({ ...before, type: back });
  }
  expect(ticket('tsk-4')).toMatchObject({ key: 'ND-8', priority: 'P3', waitsFor: ['tsk-3'], relatedTo: ['tsk-7'] });
});

it("gives an issue moved to another project that project's key and drops its task links", () => {
  const store = renderStore();
  const issue = store().issues.find((item) => item.projectId === 'nightdokk' && item.taskIds.length > 0);
  if (!issue) throw new Error('The mocks need an Nightdokk issue with a linked task');
  const { title, severity, state, tags } = issue;
  act(() => store().updateIssue(issue.id, { projectId: 'grand-capital', title, severity, state, tags }));
  const moved = store().issues.find((item) => item.id === issue.id);
  expect(moved?.key).toMatch(/^GC-\d+$/);
  expect(moved?.taskIds).toEqual([]);

  act(() => store().updateIssue(issue.id, { projectId: 'grand-capital', title: 'Renamed', severity, state, tags }));
  expect(store().issues.find((item) => item.id === issue.id)?.key).toBe(moved?.key);
});

it('reopens a closed story when it gets an open task, and keeps it open after that task leaves', () => {
  const store = renderStore();
  let storyId = '';
  act(() => {
    storyId = store().addStory('brd-1', 'Story');
  });
  const partIds = () =>
    store()
      .tasks.filter(({ parentId }) => parentId === storyId)
      .map(({ id }) => id);
  const status = () => {
    const { tickets, runs, stories } = store();
    const story = stories.find(({ id }) => id === storyId);
    return story && ticketBook(tickets, runs).columnOf(story);
  };
  act(() => void store().addTask(storyId, 'First'));
  act(() => store().moveTask(storyId, 'done'));
  expect(status()).toBe('ready');
  act(() => partIds().forEach((id) => store().moveTask(id, 'done')));
  expect(status()).toBe('review');
  act(() => store().moveTask(storyId, 'done'));
  expect(status()).toBe('done');
  act(() => void store().addTask(storyId, 'Second'));
  expect(status()).toBe('doing');
  act(() => store().takeOut(partIds()[1] ?? ''));
  expect(status()).toBe('review');
});

it('does not put a task in a story that the task waits for', () => {
  const store = renderStore();
  const task = () => store().tickets.find(({ key }) => key === 'ND-27');
  act(() => void store().addTaskDependency('tsk-19', 'ND-4'));
  const before = task();
  let refusal: string | null = null;
  act(() => {
    refusal = store().putInside('ND-27', 'ND-4');
  });
  expect(refusal).toBe('ND-27 would wait for itself: ND-27 → ND-4 → ND-27.');
  expect(task()).toEqual(before);
});

it('moves a ticket with all its parts to the board of its new parent', () => {
  const store = renderStore();
  const ticket = (key: string) => store().tickets.find((item) => item.key === key);
  act(() => void store().putInside('ND-27', 'ND-11'));
  expect(ticket('ND-27')).toMatchObject({ parentId: 'tsk-7', boardId: 'brd-1' });
  act(() => void store().putInside('ND-11', 'ND-32'));
  expect(ticket('ND-11')).toMatchObject({ parentId: 'st-9', boardId: 'brd-4' });
  expect(ticket('ND-27')).toMatchObject({ parentId: 'tsk-7', boardId: 'brd-4' });
});

it('gives no parts to a ticket that an agent works on, and no agent to a ticket with parts', () => {
  const store = renderStore();
  const refusals: (string | null)[] = [];
  const before = { tickets: store().tickets, runs: store().runs };
  act(() => {
    refusals.push(store().putInside('ND-27', 'ND-26'), store().addTask('tsk-18', 'Part'));
  });
  const refusal = 'ND-26 has an agent, and only a ticket without parts can have one.';
  expect(refusals).toEqual([refusal, refusal]);
  expect({ tickets: store().tickets, runs: store().runs }).toEqual(before);
  act(() => void store().putInside('ND-27', 'ND-11'));
  expect(() => {
    act(() => store().setRunTask('run-106', 'tsk-7'));
  }).toThrow('ND-11 has parts');
});

it('moves the run of a split ticket to its first part, or cancels it', () => {
  const store = renderStore();
  const ticket = (key: string) => store().tickets.find((item) => item.key === key);
  const run = () => store().runs.find(({ id }) => id === 'run-104');
  const owner = store().tickets.find(({ work }) => work.kind === 'agent' && work.runId === 'run-104');
  if (!owner) throw new Error('The mocks need a ticket with run-104');
  act(() => void store().putInside('ND-27', owner.key, 'move'));
  expect(ticket('ND-27')).toMatchObject({ parentId: owner.id, work: { kind: 'agent', runId: 'run-104' } });
  expect(ticket(owner.key)?.work.kind).toBe('human');
  expect(run()?.status.state).not.toBe('cancelled');

  act(() => void store().putInside('ND-11', 'ND-27', 'cancel'));
  expect(run()?.status.state).toBe('cancelled');
  expect(ticket('ND-27')?.work.kind).toBe('human');
  expect(ticket('ND-11')?.parentId).toBe(ticket('ND-27')?.id);
  expect(ticket('ND-27')?.pastRunIds).toEqual(['run-104']);
  expect(ticket(owner.key)?.pastRunIds).toBeUndefined();
});

it.each(['move', 'cancel'] as const)('splits a ticket with an agent by the title of its first part: %s', (parentRun) => {
  const store = renderStore();
  const run = () => store().runs.find(({ id }) => id === 'run-104');
  const owner = store().tickets.find(({ work }) => work.kind === 'agent' && work.runId === 'run-104');
  if (!owner) throw new Error('The mocks need a ticket with run-104');
  act(() => void store().addTask(owner.id, ' Write the test ', parentRun));
  const part = store().tickets.find(({ title }) => title === 'Write the test');
  expect(part).toMatchObject({ parentId: owner.id, boardId: owner.boardId });
  expect(store().tickets.find(({ id }) => id === owner.id)?.work.kind).toBe('human');
  const told = run()?.stream.filter(
    (entry) => entry.kind === 'message' && entry.text.includes(`only on ${part?.key ?? ''} "Write the test"`),
  );
  expect(told).toHaveLength(parentRun === 'move' ? 1 : 0);
  expect(run()?.status.state === 'cancelled').toBe(parentRun === 'cancel');
  expect(part?.work.kind).toBe(parentRun === 'move' ? 'agent' : 'human');
});

it('keeps the finished run of a ticket that opens again because of a new part, and lets you close it and unlink the run', () => {
  const store = renderStore();
  const parent = () => {
    const found = store().tickets.find(({ key }) => key === 'ND-5');
    if (!found) throw new Error('ND-5 is missing');
    return { runs: runIdsOf(found), work: found.work };
  };
  act(() => void store().putInside('ND-27', 'ND-5'));
  expect(parent()).toEqual({ runs: ['run-111'], work: { kind: 'human', column: 'backlog' } });
  act(() => store().moveTask('tsk-19', 'done'));
  act(() => store().moveTask('tsk-1', 'done'));
  expect(parent()).toEqual({ runs: ['run-111'], work: { kind: 'human', column: 'done' } });
  act(() => store().setRunTask('run-111', null));
  expect(parent().runs).toEqual([]);
});

it('opens a merged ticket again when all its parts are done, and keeps its run', () => {
  const store = renderStore();
  act(() => void store().putInside('ND-10', 'ND-5'));
  act(() => store().moveTask('tsk-1', 'review'));
  const parent = store().tickets.find(({ key }) => key === 'ND-5');
  expect(parent?.work).toEqual({ kind: 'human', column: 'backlog' });
  expect(parent?.pastRunIds).toEqual(['run-111']);
});

it('closes a waiting ticket as "Won\'t do", keeps the tickets behind it blocked, and starts nothing that still waits', () => {
  const store = renderStore();
  const byKey = (key: string) => {
    const ticket = store().tickets.find((item) => item.key === key);
    if (!ticket) throw new Error(`No ${key}`);
    return ticket;
  };
  const columnOf = (key: string) => ticketBook(store().tickets, store().runs).columnOf(byKey(key));
  const keys = ['First', 'Second', 'Third'].map((title) => {
    act(() => void store().addStory('brd-1', title));
    const key = store().tickets.at(-1)?.key ?? '';
    act(() => store().setTicketType(byKey(key).id, 'task'));
    return key;
  }) as [string, string, string];
  const [first, second, third] = keys;
  act(() => void store().addTaskDependency(byKey(second).id, first));
  act(() => void store().addTaskDependency(byKey(third).id, second));
  act(() => store().closeAsWontDo(byKey(second).id));
  expect([columnOf(second), columnOf(third)]).toEqual(['done', 'backlog']);
  act(() => store().moveTask(byKey(second).id, 'done'));
  expect(byKey(second).work).toEqual({ kind: 'human', column: 'done', wontDo: true });
  expect(columnOf(third)).toBe('backlog');
  act(() => store().moveTask(byKey(second).id, 'doing'));
  expect(columnOf(second)).toBe('done');
  act(() => store().moveTask(byKey(second).id, 'backlog'));
  expect(columnOf(second)).toBe('backlog');
  act(() => store().closeAsWontDo(byKey(second).id));
  act(() => store().removeTaskDependency(byKey(third).id, byKey(second).id));
  expect(columnOf(third)).toBe('ready');
  expect(byKey(third).history?.at(-1)?.reason).toBe('Nothing blocks it now');
});

it('gives a moved run to the part without the status that the parent had before the run', () => {
  const store = renderStore();
  const ticket = (key: string) => store().tickets.find((item) => item.key === key);
  act(() => store().setRunTask('run-106', 'tsk-7'));
  expect(ticket('ND-11')?.work).toMatchObject({ previousWork: { kind: 'to_start' } });
  act(() => void store().putInside('ND-27', 'ND-11', 'move'));
  expect(ticket('ND-27')?.work).toEqual({ kind: 'agent', runId: 'run-106' });
});

it('says "Merged" also after the merged run is unlinked, and links no run to a done ticket', () => {
  const store = renderStore();
  const ticket = (id: string) => store().tickets.find((item) => item.id === id);
  act(() => store().setRunTask('run-112', null));
  const unlinked = ticket('tsk-8');
  if (!unlinked) throw new Error('No tsk-8');
  expect(statusReasons(unlinked, null, ticketBook(store().tickets, store().runs))).toEqual(['Merged']);
  expect(() => {
    act(() => store().setRunTask('run-112', 'tsk-9'));
  }).toThrow('ND-14 is done');
  expect(ticket('tsk-9')?.work).toMatchObject({ wontDo: true });
});
