import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { chatTab } from './RunChat';
import { conversationMarkdown } from '@/features/chat-export/exportChat';

describe('conversationMarkdown', () =>
  it('writes the conversation with commands, task lists and questions', () => {
    const run = INITIAL_RUNS.find(({ id }) => id === 'run-105');
    if (!run) throw new Error('run-105 is missing');
    const markdown = conversationMarkdown(run, 'Coordinator');
    expect(markdown).toMatch(/^# Resolve multi-currency rounding/);
    expect(markdown).toContain('```console\n$ npm run test -- statement-export\nFAIL');
    expect(markdown).toContain('- [x] Reproduce the $0.01 delta in a test');
    expect(markdown).toContain('**Coordinator** · 09:16 · Question');
  }));

describe('chatTab', () =>
  it('counts a question and a plan to approve until the chat is open', () => {
    const counts = ['run-123', 'run-122', 'run-121'].map((id) => {
      const run = INITIAL_RUNS.find((item) => item.id === id);
      if (!run) throw new Error(`${id} is missing`);
      return [chatTab(run, false).count, chatTab(run, true).count];
    });
    expect(counts).toEqual([
      [1, undefined],
      [1, undefined],
      [undefined, undefined],
    ]);
  }));
