import { z } from 'zod';
import { InvalidValueError } from '../core/errors.ts';
import type { LimitQuestion, ProviderEvent, ProviderPort } from '../core/providers.ts';
import { AgentProgram } from './agentProgram.ts';
import { antigravityLimitQuestion } from './antigravityLimits.ts';
import { parseLine, TokenCount, warningFor } from './lines.ts';

const AGY_SETTINGS_DIR = '/opt/nightdokk';
const SILENT_STEPS = new Set(['user_input', 'agent_response', 'system_message', 'unknown']);
const TOOL_STEPS = new Set(['tool', 'subagent']);
const AGENT_ERROR = 'agent executor error: generating and executing: ';
const REQUEST_ERROR =
  /^doRequest: error sending request: Post "https:\/\/[^"\s]+": (?:net\/http: |(?:dial|read|write) tcp [0-9a-f.:>[\]-]+: )?(?<cause>[^"]+)$/;
const NETWORK_ERRORS = new Set([
  'Bad Gateway',
  'EOF',
  'unexpected EOF',
  'TLS handshake timeout',
  'connect: connection refused',
  'connect: network is unreachable',
  'connect: no route to host',
  'i/o timeout',
  'read: connection reset by peer',
  'write: broken pipe',
]);
const CONVERSATION_LOST = /^conversation "[^"]*" not found/;

const Usage = z.object({
  input_tokens: TokenCount,
  output_tokens: TokenCount,
  cache_read_tokens: TokenCount.default(0),
});
type Usage = z.output<typeof Usage>;

const Step = z.object({
  step_type: z.string(),
  state: z.enum(['ACTIVE', 'DONE', 'ERROR']),
  tool_name: z.string().nullish(),
});
type Step = z.output<typeof Step>;

const Result = z.object({
  status: z.enum(['SUCCESS', 'ERROR']),
  error: z.string().nullish(),
  usage: Usage.nullish(),
});
type Result = z.output<typeof Result>;

const Line = z.object({
  event: z.string(),
  conversation_id: z.string().nullish(),
  step_update: Step.nullish(),
  result: Result.nullish(),
});
type Line = z.output<typeof Line>;

function stepEvents(line: string, step: Step): ProviderEvent[] {
  if (SILENT_STEPS.has(step.step_type)) return [];
  if (!TOOL_STEPS.has(step.step_type) || typeof step.tool_name !== 'string') return [warningFor(line)];
  if (step.state === 'ACTIVE') return [{ kind: 'tool_call', name: step.tool_name, running: true }];
  return [{ kind: 'tool_result', count: 1 }];
}

function hadNoAnswer(message: string): boolean {
  const request = message.startsWith(AGENT_ERROR) ? message.slice(AGENT_ERROR.length) : message;
  return NETWORK_ERRORS.has(REQUEST_ERROR.exec(request)?.groups?.cause ?? '');
}

function errorEvent(message: string): ProviderEvent {
  if (hadNoAnswer(message)) return { kind: 'connection_lost', message };
  return { kind: CONVERSATION_LOST.test(message) ? 'conversation_lost' : 'error', message };
}

const usageEvent = (model: string | null, usage: Usage): ProviderEvent => ({
  kind: 'token_usage',
  model,
  counts: {
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cache_read_tokens: usage.cache_read_tokens,
    cache_write_tokens: 0,
  },
  total_of: '',
});

function resultEvents(model: string | null, { status, error, usage }: Result): ProviderEvent[] {
  const used = usage ? [usageEvent(model, usage)] : [];
  if (status === 'ERROR') return [...used, errorEvent(error || 'Antigravity reported an error')];
  return [...used, { kind: 'completed' }];
}

function events(line: string, event: Line, model: string | null): ProviderEvent[] {
  const { event: kind, conversation_id: conversationId, step_update: step, result } = event;
  if (kind === 'init' && typeof conversationId === 'string') return [{ kind: 'session_id', session_id: conversationId }];
  if (kind === 'step_update' && step) return stepEvents(line, step);
  if (kind === 'result' && result) return resultEvents(model, result);
  return [warningFor(line)];
}

export class AntigravityProvider extends AgentProgram implements ProviderPort {
  readonly apiHosts: ReadonlySet<string> = new Set([
    'cloudcode-pa.googleapis.com',
    'daily-cloudcode-pa.googleapis.com',
    'oauth2.googleapis.com',
    'www.googleapis.com',
  ]);
  readonly aiHost = 'cloudcode-pa.googleapis.com';

  buildCommand(prompt: string, resumeSessionId: string | null, mode: string): readonly string[] {
    if (mode !== 'autonomous') throw new InvalidValueError(`Unsupported Antigravity mode: ${mode}`);
    const resume = resumeSessionId === null ? [] : ['--resume', resumeSessionId];
    const model = this.model === null ? [] : ['--model', this.model];
    return [
      this.binary,
      '--dangerously-skip-permissions',
      '--add-dir',
      AGY_SETTINGS_DIR,
      '--output-format',
      'stream-json',
      ...model,
      ...resume,
      `--print=${prompt}`,
    ];
  }

  parseStreamLine(line: string): readonly ProviderEvent[] {
    return parseLine(line, Line, (read, event) => events(read, event, this.model));
  }

  limitQuestion(): LimitQuestion {
    return antigravityLimitQuestion(this.binary);
  }
}
