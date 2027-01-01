import { readFileSync } from 'node:fs';

const BLANK = 'text';
const UNKNOWN_LINE = 'a line that is not JSON';
const PROTOCOL_KEYS = new Set([
  'type',
  'subtype',
  'status',
  'stop_reason',
  'terminal_reason',
  'rateLimitType',
  'startup_failure_reason',
  'api_error',
]);
const PROTOCOL_WORD = /^[a-z_]{1,40}$/;
const TOOL_NAME = /^[A-Za-z]{1,40}$/;
const MODEL = /^claude-[a-z0-9-]{1,40}$/;
const KEY = /^[A-Za-z_]{1,40}$/;
const OPAQUE_KEYS = new Set(['input', 'tool_use_result']);
const KEPT_IN_OPAQUE = new Set(['type', 'questions', 'question']);
const DECIDING_STARTS = ['Failed to authenticate', 'Not logged in'];
const DECIDING_PART = '529 Overloaded';

interface Place {
  readonly key: string;
  readonly opaque: boolean;
  readonly toolUse: boolean;
}

function blankText(text: string): string {
  if (text === '') return '';
  const start = DECIDING_STARTS.find((each) => text.startsWith(each));
  if (start !== undefined) return start;
  return text.includes(DECIDING_PART) ? DECIDING_PART : BLANK;
}

function keeps(text: string, { key, toolUse }: Place): boolean {
  if (PROTOCOL_KEYS.has(key)) return PROTOCOL_WORD.test(text);
  if (key === 'canonicalModel') return MODEL.test(text);
  return key === 'name' && toolUse && TOOL_NAME.test(text);
}

function blankString(text: string, place: Place): string {
  return !place.opaque && keeps(text, place) ? text : blankText(text);
}

function keyFor(key: string, index: number, { key: parent, opaque }: Place): string {
  if (opaque) return KEPT_IN_OPAQUE.has(key) ? key : `key_${String(index)}`;
  const known = parent === 'modelUsage' ? MODEL.test(key) : KEY.test(key);
  return known ? key : `key_${String(index)}`;
}

function blankObject(value: object, place: Place): object {
  const type: unknown = 'type' in value ? value.type : null;
  const blanked = Object.entries(value).map(([key, inner], index) => {
    const opaque = place.opaque || OPAQUE_KEYS.has(key) || (key === 'content' && type === 'tool_result');
    const name = keyFor(key, index, place);
    return [name, blank(inner, { key: name, opaque, toolUse: type === 'tool_use' })] as const;
  });
  return Object.fromEntries(blanked);
}

function blank(value: unknown, place: Place): unknown {
  if (typeof value === 'string') return blankString(value, place);
  if (typeof value === 'number') return place.opaque ? 0 : value;
  if (Array.isArray(value)) return value.map((each) => blank(each, place));
  return typeof value === 'object' && value !== null ? blankObject(value, place) : value;
}

export function recordedLine(line: string): string {
  if (line.trim() === '') return '';
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return UNKNOWN_LINE;
  }
  return JSON.stringify(blank(value, { key: '', opaque: false, toolUse: false }));
}

export const recording = (log: string): string =>
  log
    .split('\n')
    .map(recordedLine)
    .filter((line) => line !== '')
    .map((line) => `${line}\n`)
    .join('');

if (import.meta.main) process.stdout.write(recording(readFileSync(0, 'utf8')));
