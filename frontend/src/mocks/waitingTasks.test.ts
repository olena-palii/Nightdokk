import { expect, it } from 'vitest';
import { INITIAL_MANAGERS } from './managers';
import { LEAD_QUESTIONS } from './homeRuns';
import { INITIAL_BOARDS, INITIAL_RUNS, INITIAL_TICKETS } from './mockData';

it('has a question to you for every task of a board whose run waits for an answer', () => {
  const waiting = INITIAL_TICKETS.flatMap((ticket) => {
    const { work } = ticket;
    const run = work.kind === 'agent' ? INITIAL_RUNS.find(({ id }) => id === work.runId) : undefined;
    return run?.status.state === 'waiting_input' ? [ticket] : [];
  });
  expect(waiting.length).toBeGreaterThan(0);
  const unasked = waiting.filter(({ key, title, boardId }) => {
    const board = INITIAL_BOARDS.find(({ id }) => id === boardId);
    const manager = INITIAL_MANAGERS.find((item) => item.boardId === boardId);
    const questions = manager?.questions ?? LEAD_QUESTIONS[`lead-${board?.projectId ?? ''}`] ?? [];
    return !questions.some(({ reason }) => reason.includes(key) || reason.includes(title));
  });
  expect(unasked.map(({ key }) => key)).toEqual([]);
});
