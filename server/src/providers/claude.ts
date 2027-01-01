import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import type { LimitQuestion, ProviderEvent, ProviderPort } from '../core/providers.ts';
import { timeOf, type Time } from '../core/time.ts';
import type { LimitWindowKind } from '../core/usage.ts';
import { claudeLimitQuestion } from './claudeLimits.ts';
import { parseLine, tag, TokenCount, warningFor } from './lines.ts';

const SYSTEM_NOTICES = new Set([
  'api_retry',
  'background_tasks_changed',
  'commands_changed',
  'compact_boundary',
  'control_request_progress',
  'files_persisted',
  'hook_progress',
  'hook_response',
  'hook_started',
  'informational',
  'model_refusal_fallback',
  'plugin_install',
  'session_state_changed',
  'session_writes_lost',
  'status',
  'task_notification',
  'task_progress',
  'task_started',
  'task_updated',
  'thinking_tokens',
  'worker_shutting_down',
]);
const TROUBLE_NOTICES = new Set(['model_refusal_no_fallback', 'permission_denied']);
const NOTICES = new Set(['auth_status', 'conversation_reset', 'prompt_suggestion', 'tool_progress', 'tool_use_summary']);
const SIGNED_OUT = ['Failed to authenticate', 'Not logged in'];
const OVERLOADED = new Set<number | null>([429, 529]);
const OVERLOADED_MESSAGE = '529 Overloaded';
const NO_CONNECTION = 'connection_failed';
const CONVERSATION_GONE = 'resume_target_not_found';
const GONE_MESSAGE =
  'Claude could not find the conversation of this session, so the session cannot continue. ' +
  "The agent's files and commits are still in the session's folder. " +
  'Start a new session and tell it what is left to do.';
const FINISHED = new Set<string | null>([null, 'completed', 'stop_hook_prevented']);
const WEB_TOOLS = ['WebFetch', 'WebSearch'];
const TOOLS_THAT_OUTLIVE_THE_ANSWER = ['Monitor', 'ScheduleWakeup', 'CronCreate', 'Workflow'];
const SILENT_BLOCKS = new Set(['text', 'thinking', 'redacted_thinking', 'server_tool_use', 'web_search_tool_result']);
const WINDOWS = new Map<string | null, LimitWindowKind>([
  ['five_hour', '5h'],
  ['seven_day', '7d'],
]);

const Text = z.string().nullish();
const Whole = z.number().refine(Number.isInteger);

const ModelUsage = z.object({
  canonicalModel: Text,
  inputTokens: TokenCount,
  outputTokens: TokenCount,
  cacheReadInputTokens: TokenCount,
  cacheCreationInputTokens: TokenCount,
});

const Question = z.object({ question: z.string() });

const QuestionInput = z.object({ questions: z.array(Question) });

const Block = z.object({ type: z.string(), name: Text, input: z.unknown().optional() });
type Block = z.output<typeof Block>;

const Message = z.object({ content: z.union([z.array(Block), z.string()]) });
type Message = z.output<typeof Message>;

const RateLimitInfo = z.object({
  status: z.enum(['allowed', 'allowed_warning', 'rejected']),
  resetsAt: Whole.nullish(),
  rateLimitType: Text,
});
type RateLimitInfo = z.output<typeof RateLimitInfo>;

const Line = z.object({
  type: z.string(),
  subtype: Text,
  session_id: Text,
  message: z.union([Message, z.string()]).nullish(),
  modelUsage: z.record(z.string(), ModelUsage).nullish(),
  is_error: z.boolean().nullish(),
  errors: z.array(z.string()).nullish(),
  result: Text,
  api_error_status: Whole.nullish(),
  api_error: Text,
  stop_reason: Text,
  terminal_reason: Text,
  num_turns: Whole.nullish(),
  startup_failure_reason: Text,
  rate_limit_info: RateLimitInfo.nullish(),
});
type Line = z.output<typeof Line>;

function questionEvent(block: Block): ProviderEvent | null {
  const questions = QuestionInput.safeParse(block.input).data?.questions;
  if (!questions?.length) return null;
  return { kind: 'waiting_input', prompt: questions.map(({ question }) => question).join('\n') };
}

function blockEvent(line: string, block: Block): ProviderEvent | null {
  if (SILENT_BLOCKS.has(block.type)) return null;
  if (block.type !== 'tool_use' || typeof block.name !== 'string') {
    return warningFor(line, `content/${tag(block.type) ?? 'other'}`);
  }
  if (block.name === 'AskUserQuestion') return questionEvent(block) ?? warningFor(line, 'content AskUserQuestion');
  return { kind: 'tool_call', name: block.name, running: true };
}

function messageEvents(line: string, { content }: Message): ProviderEvent[] {
  if (typeof content === 'string') return [warningFor(line, 'with text content')];
  return content.map((block) => blockEvent(line, block)).filter((event) => event !== null);
}

function resetTime(seconds: number): Time | null {
  try {
    return timeOf(new Date(seconds * 1000));
  } catch (error) {
    if (error instanceof InvalidValueError) return null;
    throw error;
  }
}

function limitEvents(line: string, info: RateLimitInfo): ProviderEvent[] {
  if (info.status !== 'rejected') return [];
  if (typeof info.resetsAt !== 'number') return [warningFor(line, 'without resetsAt')];
  const resetsAt = resetTime(info.resetsAt);
  if (resetsAt === null) return [warningFor(line, 'with an impossible resetsAt')];
  const window = WINDOWS.get(info.rateLimitType ?? null) ?? null;
  return [{ kind: 'rate_limit', resets_at: resetsAt, window, overloaded: false }];
}

const isMessage = (message: Line['message']): message is Message => typeof message === 'object' && message !== null;

function resultsClosed(message: Line['message']): ProviderEvent[] {
  if (!isMessage(message) || typeof message.content === 'string') return [];
  const closed = message.content.filter((block) => block.type === 'tool_result').length;
  return closed > 0 ? [{ kind: 'tool_result', count: closed }] : [];
}

const isOverload = (status: number | null, text: string): boolean =>
  OVERLOADED.has(status) || (status === null && text.includes(OVERLOADED_MESSAGE));

function failedTurn(result: Line, text: string): ProviderEvent {
  const status = result.api_error_status ?? null;
  if (result.subtype === 'error_max_turns') return { kind: 'retry', reason: 'turn_limit', message: text };
  if (status === null && result.api_error === NO_CONNECTION) return { kind: 'connection_lost', message: text };
  if (isOverload(status, text)) return { kind: 'rate_limit', resets_at: null, window: null, overloaded: true };
  if (status !== null && status >= 500 && status < 600) return { kind: 'retry', reason: 'transient', message: text };
  return { kind: 'error', message: text };
}

function errorEvent(result: Line): ProviderEvent {
  if (result.startup_failure_reason === CONVERSATION_GONE) return { kind: 'conversation_lost', message: GONE_MESSAGE };
  const message = (result.errors ?? []).join('\n') || result.result || result.subtype || '';
  if (result.subtype === 'error_max_budget_usd') {
    return { kind: 'stop', stop: 'cost_limit', message: message || 'Claude reached its cost limit' };
  }
  if (SIGNED_OUT.some((start) => message.startsWith(start))) return { kind: 'stop', stop: 'sign_in', message };
  return failedTurn(result, message || 'Claude reported an error');
}

function successEvent({ terminal_reason }: Line): ProviderEvent {
  const reason = terminal_reason ?? null;
  if (FINISHED.has(reason)) return { kind: 'completed' };
  return { kind: 'error', message: `Claude stopped before it finished its answer: ${String(reason)}` };
}

const usageEvents = (result: Line): ProviderEvent[] =>
  Object.entries(result.modelUsage ?? {}).map(([model, counts]) => ({
    kind: 'token_usage',
    model: counts.canonicalModel || model,
    counts: {
      input_tokens: counts.inputTokens,
      output_tokens: counts.outputTokens,
      cache_read_tokens: counts.cacheReadInputTokens,
      cache_write_tokens: counts.cacheCreationInputTokens,
    },
    total_of: model,
  }));

function resultEvents(line: string, result: Line, isError: boolean): ProviderEvent[] {
  if (!isError && result.num_turns === 0 && !result.result) return [];
  const usage = usageEvents(result);
  if (isError) return [...usage, errorEvent(result)];
  if (result.stop_reason === 'refusal') {
    const message = result.result || 'no reason given';
    return [...usage, { kind: 'waiting_input', prompt: `Claude declined this request: ${message}` }];
  }
  if (result.subtype === 'success') return [...usage, successEvent(result)];
  return [warningFor(line), ...usage];
}

function systemEvents(line: string, { subtype, session_id }: Line): ProviderEvent[] {
  if (subtype === 'init' && typeof session_id === 'string') return [{ kind: 'session_id', session_id }];
  const name = subtype ?? '';
  return !TROUBLE_NOTICES.has(name) && SYSTEM_NOTICES.has(name) ? [] : [warningFor(line)];
}

function events(line: string, event: Line): ProviderEvent[] {
  const { type, message, rate_limit_info: info, is_error: isError } = event;
  if (type === 'system') return systemEvents(line, event);
  if (type === 'user') return resultsClosed(message);
  if (NOTICES.has(type)) return [];
  if (type === 'assistant' && isMessage(message)) return messageEvents(line, message);
  if (type === 'rate_limit_event' && info) return limitEvents(line, info);
  if (type === 'result' && typeof isError === 'boolean') return resultEvents(line, event, isError);
  return [warningFor(line)];
}

export class ClaudeProvider implements ProviderPort {
  readonly apiHosts: ReadonlySet<string> = new Set(['api.anthropic.com', 'platform.claude.com']);
  readonly aiHost = 'api.anthropic.com';
  readonly #binary: string;
  readonly #model: string | null;

  constructor(binary: string, model: string | null = null) {
    this.#binary = binary;
    this.#model = model;
  }

  buildCommand(prompt: string, resumeSessionId: string | null, mode: string): readonly string[] {
    if (mode !== 'autonomous') throw new InvalidValueError(`Unsupported Claude mode: ${mode}`);
    const resume = resumeSessionId === null ? [] : ['--resume', resumeSessionId];
    const model = this.#model === null ? [] : ['--model', this.#model];
    return [
      this.#binary,
      '--print',
      '--dangerously-skip-permissions',
      '--disallowedTools',
      [...WEB_TOOLS, ...TOOLS_THAT_OUTLIVE_THE_ANSWER].join(','),
      '--output-format',
      'stream-json',
      '--verbose',
      ...model,
      ...resume,
      '--',
      prompt,
    ];
  }

  parseStreamLine(line: string): readonly ProviderEvent[] {
    return parseLine(line, Line, events);
  }

  limitQuestion(): LimitQuestion {
    return claudeLimitQuestion(this.#binary);
  }
}
