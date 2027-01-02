import type { ProviderEvent, ProviderPort } from '../core/providers.ts';
import { later } from '../core/time.ts';
import { NOW } from './samples.ts';

const MINUTE = 60_000;
export const IN_FIVE_MINUTES = later(NOW, 6 * MINUTE);
export const IN_TWO_DAYS = later(NOW, 2 * 24 * 60 * MINUTE);

const tokens = (input_tokens: number, output_tokens: number, total_of: string): ProviderEvent => ({
  kind: 'token_usage',
  model: null,
  counts: { input_tokens, output_tokens, cache_read_tokens: 0, cache_write_tokens: 0 },
  total_of,
});

const EVENTS: Readonly<Record<string, readonly ProviderEvent[]>> = {
  id: [{ kind: 'session_id', session_id: 'provider-id' }],
  tool: [{ kind: 'tool_call', name: 'bash', running: true }],
  'tool done': [{ kind: 'tool_result', count: 1 }],
  wait: [{ kind: 'waiting_input', prompt: 'Which file?' }],
  'wait and work': [
    { kind: 'waiting_input', prompt: 'Which file?' },
    { kind: 'tool_call', name: 'bash', running: true },
  ],
  progress: [{ kind: 'tool_call', name: 'read', running: false }, tokens(5, 3, 'progress')],
  done: [tokens(2, 1, 'done'), { kind: 'completed' }],
  quota: [{ kind: 'rate_limit', resets_at: IN_FIVE_MINUTES, window: '5h', overloaded: false }],
  'week used up': [{ kind: 'rate_limit', resets_at: IN_TWO_DAYS, window: '7d', overloaded: false }],
  'model used up': [{ kind: 'rate_limit', resets_at: IN_TWO_DAYS, window: null, overloaded: false }],
  'unknown reset': [{ kind: 'rate_limit', resets_at: null, window: null, overloaded: false }],
  overloaded: [{ kind: 'rate_limit', resets_at: null, window: null, overloaded: true }],
  'signed out': [{ kind: 'stop', stop: 'sign_in', message: 'Failed to authenticate' }],
  overspent: [{ kind: 'stop', stop: 'cost_limit', message: 'Budget used' }],
  flaky: [{ kind: 'retry', reason: 'transient', message: 'Overloaded' }],
  turns: [{ kind: 'retry', reason: 'turn_limit', message: 'Too many turns' }],
  lost: [{ kind: 'connection_lost', message: 'Could not connect' }],
  reconnecting: [{ kind: 'reconnecting', message: 'Reconnecting' }],
  forgotten: [{ kind: 'conversation_lost', message: 'No such conversation' }],
  broken: [{ kind: 'error', message: 'Something went wrong' }],
};

export const pretendProvider: ProviderPort = {
  apiHosts: new Set(['api.provider.test']),
  aiHost: 'api.provider.test',
  buildCommand: (prompt, resumed) => (resumed === null ? ['provider', prompt] : ['provider', '--resume', resumed, prompt]),
  limitQuestion: () => null,
  parseStreamLine: (line) => {
    const text = line.trim();
    return text.startsWith('new ') ? [{ kind: 'warning', shape: text.slice(4) }] : (EVENTS[text] ?? []);
  },
};
