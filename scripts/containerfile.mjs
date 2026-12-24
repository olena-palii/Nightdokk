import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const CONTAINERFILE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../containers/Containerfile');

const EXACT = String.raw`(\d+\.\d+\.\d+|\$\{\w+_VERSION\})`;
const PINNED_PACKAGE = new RegExp(String.raw`^(@[\w.-]+/)?[\w.-]+@${EXACT}$`);
const DIGEST = /@sha256:[0-9a-f]{64}$/;
const FETCH_URL = /(?<![\w/-])fetch-verified\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|]+))/g;

export function instructions(text) {
  const code = text.split('\n').filter((line) => !/^\s*#/.test(line));
  return code
    .join('\n')
    .replace(/\\\n/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [keyword, ...rest] = line.split(/\s+/);
      return { keyword: keyword.toUpperCase(), value: rest.join(' ') };
    });
}

const SUBSTITUTION = /\$\(([^()]*)\)/g;

const commands = (run) =>
  [run.replace(SUBSTITUTION, 'value'), ...[...run.matchAll(SUBSTITUTION)].map((match) => match[1])]
    .flatMap((part) => part.split(/[;&|]+/))
    .map((command) => command.trim().replace(/^(?:(?:\S+\)|then|do|else|if|!|\w+=\S*)\s+)+/, ''));

function fromProblems(value) {
  const image = value.split(' ').find((word) => !word.startsWith('--'));
  return DIGEST.test(image) ? [] : [`FROM ${image}: pin the image by digest, as name:tag@sha256:…`];
}

function argProblems(value) {
  const [name, pinned = ''] = value.split('=');
  if (name.endsWith('_VERSION') && !/^\d+\.\d+\.\d+$/.test(pinned)) return [`ARG ${value}: give an exact version, x.y.z`];
  if (/_SHA256_/.test(name) && !/^[0-9a-f]{64}$/.test(pinned)) return [`ARG ${value}: give the SHA-256 of the release file`];
  return [];
}

function npmProblems(command) {
  const install = /^npm\s+(?:install|i|add)\s(.*)$/.exec(command);
  if (!install) return [];
  return install[1]
    .replace(/--[\w-]+(=("[^"]*"|'[^']*'|\S+))?/g, '')
    .split(/\s+/)
    .map((word) => word.replace(/["']/g, ''))
    .filter((word) => word && !word.startsWith('-') && !PINNED_PACKAGE.test(word))
    .map((word) => `npm install ${word}: give an exact version, name@x.y.z`);
}

const FORBIDDEN = [
  [/^(\S*\/)?(curl|wget)\s/, 'download with fetch-verified, which checks the SHA-256'],
  [/^(\S*\/)?(ba|da|z)?sh(\s+-s)?$/, 'do not pipe a script into a shell'],
  [
    /^(pip3?|pipx|cargo|gem|go)\s+install\s|^uv\s+(tool|pip)\s+install\s|^npx\s|^git\s+clone\s/,
    'this installer is not checked for a pinned version',
  ],
];

const commandProblems = (command) => [
  ...npmProblems(command),
  ...FORBIDDEN.filter(([pattern]) => pattern.test(command)).map(([, reason]) => `${command}: ${reason}`),
];

function downloadProblems(run) {
  const urls = [...run.matchAll(FETCH_URL)].map(([, double, single, bare]) => double ?? single ?? bare);
  const floating = urls.filter((url) => !/\$\{\w+_VERSION\}/.test(url) || /latest/i.test(url));
  const problems = floating.map((url) => `${url}: name the release with a \${…_VERSION} argument`);
  if (urls.length > 0 && !run.startsWith('set -eu;')) problems.push('RUN with fetch-verified: start it with "set -eu;"');
  return problems;
}

function runProblems(value) {
  if (value.includes('<<')) return ['RUN with a heredoc is not checked; write the command inline'];
  return [...downloadProblems(value), ...commands(value).flatMap(commandProblems)];
}

const RULES = {
  FROM: fromProblems,
  ARG: argProblems,
  RUN: runProblems,
  ADD: (value) => (/:\/\//.test(value) ? [`ADD ${value}: download with fetch-verified, which checks the SHA-256`] : []),
  COPY: (value) => {
    const from = /--from=(\S+)/.exec(value);
    return from && !DIGEST.test(from[1]) ? [`COPY --from=${from[1]}: pin the image by digest`] : [];
  },
};

export const containerfileProblems = (text) => instructions(text).flatMap(({ keyword, value }) => RULES[keyword]?.(value) ?? []);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = containerfileProblems(readFileSync(CONTAINERFILE, 'utf8'));
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
}
