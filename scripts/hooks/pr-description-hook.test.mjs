import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { handle } from './pr-description-hook.mjs';

const generated = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
const clean = 'Why it changed.\n\n- What changed.\n';
const attributed = `${clean}\n${generated}\n`;
const url = 'https://github.com/o/r/pull/41';

function stubGh(body) {
  const calls = [];
  const edits = [];
  const run = (args, options) => {
    calls.push(args);
    if (args[1] === 'view') return JSON.stringify({ url, body });
    edits.push(options.input);
    return '';
  };
  return { run, calls, edits };
}

function bash(command, stdout = `${url}\n`) {
  return { tool_input: { command }, tool_response: { stdout }, cwd: '/repo' };
}

test('a body file written by the same command is cleaned on the pull request', () => {
  const gh = stubGh(attributed);
  handle(bash(`cat > body.md <<'EOF'\n${attributed}EOF\ngh pr create --title "ci: x" --body-file body.md`), gh.run);
  assert.deepEqual(gh.calls, [
    ['pr', 'view', url, '--json', 'url,body'],
    ['pr', 'edit', url, '--body-file', '-'],
  ]);
  assert.deepEqual(gh.edits, [clean]);
});

test('a body read with $(cat) is cleaned, Windows line endings and co-authors included', () => {
  const stored = `${attributed}\nCo-Authored-By: Claude <noreply@anthropic.com>\n`.replaceAll('\n', '\r\n');
  const gh = stubGh(stored);
  handle(bash('gh pr create --title "ci: x" --body "$(cat body.md)"'), gh.run);
  assert.deepEqual(gh.edits, [clean.replaceAll('\n', '\r\n')]);
});

test('a clean description is not edited', () => {
  const gh = stubGh(clean);
  handle(bash('gh pr edit 41 --title "ci: y"'), gh.run);
  assert.equal(gh.calls.length, 1);
  assert.deepEqual(gh.edits, []);
});

test('without a URL in the output, the number or the current branch picks the pull request', () => {
  const byNumber = stubGh(clean);
  handle(bash('gh pr edit 41 --body-file body.md', 'ok'), byNumber.run);
  assert.deepEqual(byNumber.calls[0], ['pr', 'view', '41', '--json', 'url,body']);
  const byBranch = stubGh(clean);
  handle(bash('gh pr create --fill', 'ok'), byBranch.run);
  assert.deepEqual(byBranch.calls[0], ['pr', 'view', '--json', 'url,body']);
});

test('other commands do not call gh', () => {
  const gh = stubGh(attributed);
  handle(bash('gh pr view 41'), gh.run);
  handle(bash('git commit -m "x"'), gh.run);
  assert.deepEqual(gh.calls, []);
});

test('a failing gh never fails the command', () => {
  const failing = () => {
    throw new Error('gh: not logged in');
  };
  assert.doesNotThrow(() => handle(bash('gh pr create --fill'), failing));
  const script = fileURLToPath(new URL('./pr-description-hook.mjs', import.meta.url));
  assert.equal(execFileSync(process.execPath, [script], { input: 'not json', encoding: 'utf8' }), '');
});
