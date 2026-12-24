import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PR_COMMAND = /\bgh\s+pr\s+(?:create|edit)\b/;
const TITLE = /(?:--title|-t)(?:\s+|=)(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))/;
const BODY_FILE = /(?:--body-file|-F)(?:\s+|=)(?:"([^"]+)"|'([^']+)'|(\S+))/;
const BACKEND = resolve(import.meta.dirname, '../..', 'backend');
const FORBIDDEN = ['run', '--frozen', '--project', BACKEND, 'python', '-m', 'repo_checks.forbidden', 'text'];

const pick = (match) => match?.slice(1).find((part) => part !== undefined);

export function pullRequestTexts(command, cwd) {
  const title = pick(TITLE.exec(command));
  const file = pick(BODY_FILE.exec(command));
  const path = file && resolve(cwd ?? '.', file);
  const fileBody = path && existsSync(path) ? readFileSync(path, 'utf8') : '';
  const rest = title === undefined ? command : command.replace(TITLE, '');
  return [...(title === undefined ? [] : [['PR title', title]]), ['PR description', `${rest}\n${fileBody}`]];
}

export function blockReason(event, run = spawnSync) {
  const command = event.tool_input?.command ?? '';
  if (!PR_COMMAND.test(command)) return null;
  const reasons = pullRequestTexts(command, event.cwd).flatMap(([label, text]) => {
    const result = run('uv', [...FORBIDDEN, label], { cwd: event.cwd, input: text, encoding: 'utf8' });
    return result.status === 0 ? [] : [result.stderr || String(result.error ?? 'the forbidden phrase check failed')];
  });
  return reasons.length === 0 ? null : reasons.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const reason = blockReason(JSON.parse(readFileSync(0, 'utf8')));
  if (reason) {
    process.stderr.write(`${reason}\n`);
    process.exit(2);
  }
}
