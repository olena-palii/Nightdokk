import { expect, it } from 'vitest';
import type { SessionEvent } from '@/api/types';
import { sessionLog } from './sessionLog';

const at = '2026-12-05T11:00:00Z';
const event = (id: number, kind: string, payload: object) => ({ id, session_id: 's', kind, payload, created_at: at }) as SessionEvent;

it('joins the same tool used again and again, and keeps questions and answers in their order', () => {
  const log = sessionLog([
    event(1, 'state_changed', { state: 'running' }),
    event(2, 'tool_call', { name: 'Bash' }),
    event(3, 'tool_call', { name: 'Bash' }),
    event(4, 'tool_call', { name: 'Edit' }),
    event(5, 'input_requested', { prompt: 'Which file?' }),
    event(6, 'user_reply', { text: 'The first', files: ['notes.md'] }),
    event(7, 'tool_call', { name: 'Edit' }),
  ]);
  expect(log).toEqual([
    { kind: 'tool', id: 2, name: 'Bash', times: 2 },
    { kind: 'tool', id: 4, name: 'Edit', times: 1 },
    { kind: 'question', id: 5, at, text: 'Which file?', files: [] },
    { kind: 'answer', id: 6, at, text: 'The first', files: ['notes.md'] },
    { kind: 'tool', id: 7, name: 'Edit', times: 1 },
  ]);
});

it('says what was blocked, not read, or too long', () => {
  const hosts = [
    { host: 'a.example', count: 1 },
    { host: 'b.example', count: 3 },
  ];
  const texts = sessionLog([
    event(1, 'network_blocked', { hosts, more_hosts: 2 }),
    event(2, 'network_blocked', { truncated: true }),
    event(3, 'warning', { shape: 'non_json', provider: 'claude', stream_offset: 0 }),
    event(4, 'user_reply', { truncated: true }),
  ]).map((entry) => (entry.kind === 'tool' ? entry.name : entry.text));
  expect(texts).toEqual([
    'Nightdokk blocked the network access to a.example, b.example (3 times) and 2 more.',
    'Nightdokk blocked the network access of the agent.',
    'Nightdokk could not read a line that the agent wrote.',
    'This text is too long to show here.',
  ]);
});
