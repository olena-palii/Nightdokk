import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import type { LimitQuestion, ProviderEvent, ProviderPort } from '../core/providers.ts';
import { AgentProgram } from './agentProgram.ts';
import { codexLimitQuestion } from './codexLimits.ts';
import { parseLine, TokenCount, warningFor } from './lines.ts';

const STDIN_NOTICE = 'Reading additional input from stdin...';
const CONVERSATION_LOST = /no rollout found for (?:thread|conversation) id /;
const RECONNECTING = 'Reconnecting... ';
const USED_UP = ['You\u2019ve hit your usage limit', "You've hit your usage limit"];
const OVERLOADED = ['Selected model is at capacity', 'exceeded retry limit, last status: 429'];
const ITEM_EVENTS = new Set(['item.started', 'item.updated', 'item.completed']);
const TOOL_ITEMS = new Set(['command_execution', 'mcp_tool_call', 'file_change', 'web_search']);
const ITEMS = new Set([...TOOL_ITEMS, 'agent_message', 'reasoning', 'collab_tool_call', 'todo_list']);

const Usage = z.object({
  input_tokens: TokenCount,
  output_tokens: TokenCount,
  cached_input_tokens: TokenCount,
  cache_write_input_tokens: TokenCount.default(0),
});
type Usage = z.output<typeof Usage>;

const Item = z.object({ type: z.string() });

const Failure = z.object({ message: z.string() });

const Line = z.object({
  type: z.string(),
  thread_id: z.string().nullish(),
  item: Item.nullish(),
  usage: Usage.nullish(),
  error: Failure.nullish(),
  message: z.string().nullish(),
});
type Line = z.output<typeof Line>;

const startsWithAny = (text: string, starts: readonly string[]): boolean => starts.some((start) => text.startsWith(start));

function errorEvent(message: string): ProviderEvent {
  if (startsWithAny(message, USED_UP)) return { kind: 'rate_limit', resets_at: null, window: null, overloaded: false };
  if (startsWithAny(message, OVERLOADED)) return { kind: 'rate_limit', resets_at: null, window: null, overloaded: true };
  return { kind: CONVERSATION_LOST.test(message) ? 'conversation_lost' : 'error', message };
}

function errorEvents(line: string, message: string): ProviderEvent[] {
  if (message.startsWith(RECONNECTING)) return [warningFor(line, 'reconnecting'), { kind: 'reconnecting', message }];
  return [errorEvent(message)];
}

function itemEvents(line: string, kind: string, item: string): ProviderEvent[] {
  if (!ITEMS.has(item)) return [warningFor(line)];
  if (!TOOL_ITEMS.has(item)) return [];
  if (kind === 'item.started') return [{ kind: 'tool_call', name: item, running: true }];
  return kind === 'item.completed' ? [{ kind: 'tool_result', count: 1 }] : [];
}

const turnEvents = (model: string | null, usage: Usage): ProviderEvent[] => [
  {
    kind: 'token_usage',
    model,
    counts: {
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      cache_read_tokens: usage.cached_input_tokens,
      cache_write_tokens: usage.cache_write_input_tokens,
    },
    total_of: '',
  },
  { kind: 'completed' },
];

function failureEvents(line: string, { type, error, message }: Line): ProviderEvent[] {
  if (type === 'turn.failed' && error) return [errorEvent(error.message)];
  if (type === 'error' && typeof message === 'string') return errorEvents(line, message);
  return [warningFor(line)];
}

function events(line: string, event: Line, model: string | null): ProviderEvent[] {
  const { type, thread_id: threadId, item, usage } = event;
  if (type === 'thread.started' && typeof threadId === 'string') return [{ kind: 'session_id', session_id: threadId }];
  if (type === 'turn.started') return [];
  if (ITEM_EVENTS.has(type) && item) return itemEvents(line, type, item.type);
  if (type === 'turn.completed' && usage) return turnEvents(model, usage);
  return failureEvents(line, event);
}

export class CodexProvider extends AgentProgram implements ProviderPort {
  readonly apiHosts: ReadonlySet<string> = new Set(['chatgpt.com', 'auth.openai.com', 'api.openai.com']);
  readonly aiHost = 'chatgpt.com';

  buildCommand(prompt: string, resumeSessionId: string | null, mode: string): readonly string[] {
    if (mode !== 'autonomous') throw new InvalidValueError(`Unsupported Codex mode: ${mode}`);
    const model = this.model === null ? [] : ['--model', this.model];
    const options = ['--json', '--dangerously-bypass-approvals-and-sandbox', '--config', 'web_search="disabled"', ...model];
    if (resumeSessionId !== null) return [this.binary, 'exec', 'resume', ...options, '--', resumeSessionId, prompt];
    return [this.binary, 'exec', ...options, '--', prompt];
  }

  parseStreamLine(line: string): readonly ProviderEvent[] {
    const text = line.trim();
    if (text === STDIN_NOTICE) return [];
    if (!text.startsWith('{') && CONVERSATION_LOST.test(line)) return [{ kind: 'conversation_lost', message: text }];
    return parseLine(line, Line, (read, event) => events(read, event, this.model));
  }

  limitQuestion(): LimitQuestion {
    return codexLimitQuestion(this.binary);
  }
}
