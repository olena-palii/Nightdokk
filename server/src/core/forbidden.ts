import { homedir } from 'node:os';
import { distinctBy } from './distinct.ts';
import { InvalidValueError } from './errors.ts';
import { isBlank, linesOf, strip } from './lines.ts';

type Environment = Readonly<Partial<Record<string, string>>>;

const LIST_VARIABLE = 'NIGHTDOKK_FORBIDDEN_PHRASES';
const DEFAULT_LIST = '~/.config/nightdokk/forbidden-phrases.txt';
const MESSAGE_VARIABLE = 'NIGHTDOKK_FORBIDDEN_MESSAGE';
const DEFAULT_MESSAGE = '~/.config/nightdokk/forbidden-message.txt';
const FALLBACK_MESSAGE = 'This phrase is on your local list of forbidden mentions. Rewrite the text without it.';

export interface Finding {
  readonly phrase: string;
  readonly where: string;
}

export interface Mention {
  readonly phrase: string;
  readonly line: number;
}

interface Rule {
  readonly phrase: string;
  readonly words: readonly string[];
}

function filePath(written: string): string {
  const parts = written.split('/').filter((part) => part !== '' && part !== '.');
  if (written.startsWith('/')) return `/${parts.join('/')}`;
  const [first = '.', ...rest] = parts;
  if (!first.startsWith('~')) return [first, ...rest].join('/');
  if (first !== '~') throw new InvalidValueError(`Write the whole path instead of ${first}`);
  return [homedir(), ...rest].join('/');
}

export const listPath = (env: Environment): string => filePath(env[LIST_VARIABLE] || DEFAULT_LIST);

export const messagePath = (env: Environment): string => filePath(env[MESSAGE_VARIABLE] || DEFAULT_MESSAGE);

function decode(content: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content).replace(/\r\n?/g, '\n');
  } catch (error) {
    throw new InvalidValueError('The list or message of forbidden phrases is not valid UTF-8', { cause: error });
  }
}

export const messageFrom = (content: Uint8Array | null): string => (content === null ? '' : strip(decode(content))) || FALLBACK_MESSAGE;

export const parsePhrases = (text: string): string[] =>
  linesOf(text)
    .map(strip)
    .filter((line) => line !== '' && !line.startsWith('#'));

const SAME_LETTERS: ReadonlyMap<string, string> = new Map([
  ['\u1fd3', '\u0390'],
  ['\u1fe3', '\u03b0'],
  ['\ufb05', '\ufb06'],
]);

function foldCharacter(character: string): string {
  const same = SAME_LETTERS.get(character);
  if (same !== undefined) return same;
  const upper = character.toUpperCase();
  const [folded = character] = (Array.from(upper).length === 1 ? upper : character).toLowerCase();
  return folded;
}

const folds = new Map<string, string>();

function foldOnce(character: string): string {
  const known = folds.get(character);
  if (known !== undefined) return known;
  const folded = foldCharacter(character);
  folds.set(character, folded);
  return folded;
}

const fold = (text: string): string =>
  text.replace(/\p{ASCII}+|\P{ASCII}/gu, (part) => (part.charCodeAt(0) < 128 ? part.toLowerCase() : foldOnce(part)));

const isSeparator = (character: string): boolean => character === '_' || character === '-' || isBlank(character);

function afterSeparators(text: string, start: number): number {
  let end = start;
  while (end < text.length && isSeparator(text.charAt(end))) end += 1;
  return end;
}

function isWholeWord(text: string, start: number, end: number): boolean {
  const before = text.slice(Math.max(start - 2, 0), start);
  return !/[\p{L}\p{N}]$/u.test(before) && !/^[\p{L}\p{N}]/u.test(text.slice(end, end + 2));
}

function endOfPhrase(text: string, folded: string, start: number, words: readonly string[]): number | null {
  let end = start;
  for (const [index, word] of words.entries()) {
    if (index > 0) end = afterSeparators(text, end);
    if (!folded.startsWith(word, end)) return null;
    end += word.length;
  }
  return isWholeWord(text, start, end) ? end : null;
}

function* startsOf(text: string, folded: string, words: readonly string[]): Generator<number> {
  const [first = ''] = words;
  let start = folded.indexOf(first);
  while (start !== -1) {
    const end = endOfPhrase(text, folded, start, words);
    if (end !== null) yield start;
    start = folded.indexOf(first, end ?? start + 1);
  }
}

function* linesAt(text: string, starts: Iterable<number>): Generator<number> {
  let line = 1;
  let next = text.indexOf('\n');
  for (const start of starts) {
    while (next !== -1 && next < start) {
      line += 1;
      next = text.indexOf('\n', next + 1);
    }
    yield line;
  }
}

export class ForbiddenPhrases {
  readonly rules: readonly Rule[];
  constructor(phrases: Iterable<string>) {
    const rules = [...phrases].map((phrase) => ({ phrase, words: phrase.match(/[\p{L}\p{N}]+/gu) ?? [] }));
    this.rules = rules.filter(({ words }) => words.length > 0).map(({ phrase, words }) => ({ phrase, words: words.map(fold) }));
  }

  static from(content: Uint8Array | null): ForbiddenPhrases {
    return new ForbiddenPhrases(content === null ? [] : parsePhrases(decode(content)));
  }

  *eachMention(text: string): Generator<Mention> {
    const folded = fold(text);
    for (const { phrase, words } of this.rules) {
      for (const line of linesAt(text, startsOf(text, folded, words))) yield { phrase, line };
    }
  }

  mentions(text: string): Mention[] {
    return [...this.eachMention(text)];
  }
}

export const distinctFindings = (findings: Iterable<Finding>): Finding[] => distinctBy(findings, ({ phrase, where }) => [phrase, where]);

export function render(findings: Iterable<Finding>, message: string): string {
  const lines = distinctFindings(findings).map(({ phrase, where }) => `Forbidden mention of "${phrase}" in ${where}`);
  return [...lines, '', message].join('\n');
}

export function findingsInText(phrases: ForbiddenPhrases, label: string, text: string, limit = Infinity): Finding[] {
  const hasLines = /[^\n]\n+[^\n]/.test(text);
  const found = new Map<string, Finding>();
  for (const { phrase, line } of phrases.eachMention(text)) {
    const where = hasLines ? `${label}, line ${String(line)}` : label;
    found.set(JSON.stringify([phrase, where]), { phrase, where });
    if (found.size >= limit) break;
  }
  return [...found.values()];
}
