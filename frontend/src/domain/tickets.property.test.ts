import fc from 'fast-check';
import { expect, it } from 'vitest';
import { described, descriptionOf, isTask, possibleTypes, retyped, storyRefusal, ticketType, typeRefusal } from './tickets';
import { taskTypes, type BoardTask, type Story } from './types';

const details = fc.record(
  {
    title: fc.string({ minLength: 1 }),
    versions: fc.array(fc.record({ text: fc.string(), author: fc.string(), at: fc.string() })),
    relatedTo: fc.array(fc.uuid()),
    comments: fc.constant([{ id: 'c', kind: 'note' as const, author: 'You', text: 'Text', createdMinAgo: 0 }]),
  },
  { requiredKeys: ['title'] },
);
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
const inStory: BoardTask = { ...task, storyId: 'story' };
const ofAgent: BoardTask = { ...task, work: { kind: 'agent', runId: 'run' } };
const waiting: BoardTask = { ...task, waitsFor: ['other'] };
const story: Story = { id: 'story', key: 'T-2', boardId: 'board', title: 'Story' };
const free = { tasks: [task], stories: [story], issueLinked: false };

it('keeps the key and everything written about a ticket when its type changes there and back', () => {
  fc.assert(
    fc.property(details, fc.constantFrom(...taskTypes), (written, type) => {
      const asStory = retyped({ ...task, ...written }, 'story');
      expect(ticketType(asStory)).toBe('story');
      const back = retyped(asStory, type);
      expect(isTask(back)).toBe(true);
      expect(ticketType(back)).toBe(type);
      expect(back).toMatchObject({ id: task.id, key: task.key, boardId: task.boardId, ...written });
    }),
  );
});

it('lets a task become a story only when nothing depends on it being a task', () => {
  const other: BoardTask = { ...task, id: 'other', key: 'T-3', waitsFor: ['task'] };
  expect(typeRefusal(task, 'story', free)).toBeNull();
  expect(typeRefusal(inStory, 'bug', free)).toBeNull();
  expect(typeRefusal(inStory, 'story', free)).toContain('part of T-2');
  expect(typeRefusal(ofAgent, 'story', free)).toContain('An agent works on T-1');
  expect(typeRefusal(waiting, 'story', free)).toContain('Only tasks wait');
  expect(typeRefusal(task, 'story', { ...free, tasks: [task, other] })).toContain('Only tasks wait');
  expect(typeRefusal(task, 'story', { ...free, issueLinked: true })).toContain('fixes an issue');
});

it('lets a story become a task only when it has no tasks', () => {
  expect(typeRefusal(story, 'task', free)).toBeNull();
  expect(typeRefusal(story, 'story', free)).toBeNull();
  expect(typeRefusal(story, 'task', { ...free, tasks: [{ ...task, storyId: 'story' }] })).toContain('T-2 has 1 task.');
});

it('offers only the types that a ticket can have now', () => {
  expect(possibleTypes(task, free)).toEqual(['task', 'bug', 'story']);
  expect(possibleTypes(inStory, free)).toEqual(['task', 'bug']);
  expect(possibleTypes(story, free)).toEqual(['task', 'bug', 'story']);
  expect(possibleTypes(story, { ...free, tasks: [inStory] })).toEqual(['story']);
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

it('refuses a story that already holds the task or belongs to another project', () => {
  const projectOf = ({ boardId }: { boardId: string }) => boardId;
  expect(storyRefusal(task, story, projectOf)).toBeNull();
  expect(storyRefusal({ ...task, storyId: 'story' }, story, projectOf)).toContain('already part of T-2');
  expect(storyRefusal(task, { ...story, boardId: 'elsewhere' }, projectOf)).toContain('another project');
});
