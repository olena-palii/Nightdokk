import { describe, expect, it } from 'vitest';
import { INITIAL_RUNS } from '@/mocks/mockData';
import { conversationMarkdown } from '@/features/chat-export/exportChat';

describe('conversationMarkdown', () =>
  it('writes the conversation with commands, task lists and questions', () => {
    const run = INITIAL_RUNS.find(({ id }) => id === 'run-105');
    if (!run) throw new Error('run-105 is missing');
    const markdown = conversationMarkdown(run, 'Orchestrator manager');
    expect(markdown).toMatch(/^# Resolve multi-currency rounding/);
    expect(markdown).toContain('```console\n$ npm run test -- statement-export\nFAIL');
    expect(markdown).toContain('- [x] Reproduce the $0.01 delta in a test');
    expect(markdown).toContain('**Orchestrator manager** · 09:16 · Question');
  }));
