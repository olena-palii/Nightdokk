import fc from 'fast-check';
import { expect, it } from 'vitest';
import { relatedTickets, relationRefusal } from './dependencies';
import { described, descriptionOf, isTask, storyRefusal, ticketType } from './tickets';
import type { BoardTask, Story, Ticket } from './types';

const task: BoardTask = {
  id: 'task',
  key: 'T-1',
  boardId: 'board',
  storyId: null,
  title: 'Task',
  priority: 'P1',
  waitsFor: [],
  work: { kind: 'human', column: 'doing' },
};
const story: Story = { id: 'story', key: 'T-2', boardId: 'board', title: 'Story' };

it('refuses a story that already holds the task or belongs to another project', () => {
  const projectOf = ({ boardId }: { boardId: string }) => boardId;
  expect(storyRefusal(task, story, projectOf)).toBeNull();
  expect(storyRefusal({ ...task, storyId: 'story' }, story, projectOf)).toContain('already part of T-2');
  expect(storyRefusal(task, { ...story, boardId: 'elsewhere' }, projectOf)).toContain('another project');
});

it('tells a story from a task, also when the task has no type yet', () => {
  const bug: BoardTask = { ...task, type: 'bug' };
  expect([isTask(task), ticketType(task), ticketType(bug)]).toEqual([true, 'task', 'bug']);
  expect([isTask(story), ticketType(story)]).toEqual([false, 'story']);
});

it('finds every relation from both tickets, and refuses only those that exist', () => {
  const ids = ['a', 'b', 'c', 'd'];
  const links = fc.array(fc.tuple(fc.constantFrom(...ids), fc.constantFrom(...ids)).filter(([from, to]) => from !== to));
  fc.assert(
    fc.property(links, fc.constantFrom(...ids), fc.constantFrom(...ids), (pairs, from, to) => {
      const tickets = ids.map((id): Ticket => ({
        ...story,
        id,
        key: id,
        relatedTo: pairs.filter(([start]) => start === id).map(([, end]) => end),
      }));
      const ticket = (id: string) => tickets[ids.indexOf(id)] as Ticket;
      const linked = pairs.some((pair) => pair.includes(from) && pair.includes(to));
      const related = (id: string) => relatedTickets(ticket(id), tickets).map((other) => other.id);
      if (from !== to) expect([related(from).includes(to), related(to).includes(from)]).toEqual([linked, linked]);
      expect(relationRefusal(ticket(from), ticket(to), tickets) === null).toBe(from !== to && !linked);
    }),
  );
});

it('keeps every changed text of a description, and none that repeats the text before it', () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom('', 'a', 'b', ' b ')), (texts) => {
      const ticket = texts.reduce<BoardTask>((all, text) => ({ ...all, versions: described(all, { text, author: 'You', at: '' }) }), task);
      const kept = (ticket.versions ?? []).map(({ text }) => text);
      const changed = texts.map((text) => text.trim()).filter((text, index, all) => text !== (all[index - 1] ?? ''));
      expect(kept).toEqual(changed);
      expect(descriptionOf(ticket)).toBe((texts.at(-1) ?? '').trim());
    }),
  );
});
