import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HEREDOC = /(?<!<)<<-?[ \t]*(['"]?)(\w+)\1([^\n]*)\n[\s\S]*?^[ \t]*\2[ \t]*$/gm;
const REDIRECT = /\d*[<>]+&\d*-?/g;
const TOKEN = /\\\n|[^\S\n]+|(?<![^\s;&|()])#[^\n]*|([;&|()\n`]+)|((?:"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]|[^\s;&|()`"'\\])+)|["']/g;
const QUOTED = /"((?:[^"\\]|\\[\s\S])*)"|'([^']*)'|\\([\s\S])/g;
const ASSIGNMENT = /^\w+=/;
const PREFIXES = new Set(
  'if then elif else while until do ! { time env export command exec nohup sudo timeout nice xargs rtk proxy'.split(' '),
);
const PREFIX_ARGUMENT = /^(-|\d)/;
const SHELL = /(?:^|\/)(?:ba|z|da)?sh$/;
const GIT = /(?:^|\/)git$/;
const LEFTHOOK_OFF = /^LEFTHOOK=(?:0|false)$|^LEFTHOOK_EXCLUDE=./;
const HOOKS_PATH = /^core\.hookspath=/i;
const NO_VERIFY = /^--no-veri(?:f|fy)?$/;
const COMMIT_SHORT_N = /^-[a-zA-Z]*?n/;
const COMMIT_SHORT_VALUE = /^-[a-zA-Z]*?[mFCctuS]/;
const COMMIT_VALUE_NEXT = /^-[a-zA-Z]*[mFCct]$|^--(?:message|file|author|date|template)$/;

const ADVICE =
  'This command skips the git hooks. Run it without --no-verify, -n, LEFTHOOK=0 or core.hooksPath, and fix what the hooks report.\n' +
  'If a hook itself is broken, stop and tell the user.';

const unquote = (word) => word.replace(QUOTED, (_, double, single, escaped) => double?.replace(/\\(["\\$`])/g, '$1') ?? single ?? escaped);

function simpleCommands(text) {
  const commands = [[]];
  for (const [, separator, word] of text.replace(HEREDOC, '$3\n').replace(REDIRECT, ' ').matchAll(TOKEN)) {
    if (separator) commands.push([]);
    else if (word) commands.at(-1).push(unquote(word));
  }
  return commands;
}

function splitPrefix(words) {
  let start = 0;
  let afterPrefix = false;
  while (start < words.length) {
    const word = words[start];
    if (PREFIXES.has(word)) afterPrefix = true;
    else if (!ASSIGNMENT.test(word) && !(afterPrefix && PREFIX_ARGUMENT.test(word))) break;
    start += 1;
  }
  return { prefix: words.slice(0, start), program: words[start] ?? '', args: words.slice(start + 1) };
}

function commitSkips(args) {
  for (let i = 0; i < args.length && args[i] !== '--'; i += 1) {
    const valueAt = COMMIT_SHORT_VALUE.exec(args[i])?.[0].length ?? Infinity;
    const nAt = COMMIT_SHORT_N.exec(args[i])?.[0].length ?? Infinity;
    if (nAt < valueAt || NO_VERIFY.test(args[i])) return true;
    if (COMMIT_VALUE_NEXT.test(args[i])) i += 1;
  }
  return false;
}

function gitSkips(args) {
  let i = 0;
  for (; args[i]?.startsWith('-'); i += 1) {
    if (args[i] !== '-c' && args[i] !== '-C') continue;
    i += 1;
    if (HOOKS_PATH.test(args[i] ?? '')) return true;
  }
  const rest = args.slice(i + 1);
  if (args[i] === 'commit') return commitSkips(rest);
  const end = rest.indexOf('--');
  return rest.slice(0, end < 0 ? undefined : end).some((arg) => NO_VERIFY.test(arg));
}

export function skipsHooks(text) {
  return simpleCommands(text).some((words) => {
    const { prefix, program, args } = splitPrefix(words);
    if (prefix.some((word) => LEFTHOOK_OFF.test(word))) return true;
    if (GIT.test(program)) return gitSkips(args);
    const flag = SHELL.test(program) ? args.findIndex((arg) => /^-[a-z]*c$/.test(arg)) : -1;
    return flag >= 0 && skipsHooks(args[flag + 1] ?? '');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const event = JSON.parse(readFileSync(0, 'utf8'));
  if (skipsHooks(event.tool_input?.command ?? '')) {
    process.stderr.write(`${ADVICE}\n`);
    process.exit(2);
  }
}
