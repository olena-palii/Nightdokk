import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { skipsHooks } from './skip-hooks-hook.mjs';

const SCRIPT = join(import.meta.dirname, 'skip-hooks-hook.mjs');

test('every way to skip the git hooks is found', () => {
  for (const command of [
    'git commit --no-verify -m "fix: x"',
    'git commit -m "fix: x" --no-verify',
    'git commit --no-veri -m x',
    'git commit -n -m x',
    'git commit -anm "fix: x"',
    'git push --no-verify',
    'git push origin HEAD 2>&1 --no-verify',
    'git push "--no-verify"',
    'git merge --no-verify main',
    'cd backend && git -C .. push --no-verify | tail -3',
    'git add -A\ngit commit \\\n  --no-verify -m x',
    'LEFTHOOK=0 git commit -m x',
    'export LEFTHOOK=false; git push',
    'env LEFTHOOK_EXCLUDE=secrets git commit -m x',
    'git -c core.hooksPath=/dev/null commit -m x',
    'timeout 60 git push --no-verify',
    'rtk git push --no-verify',
    '/usr/bin/git push --no-verify',
    'bash -c "git push --no-verify"',
    'if true; then git push --no-verify; fi',
    'out=$(git push --no-verify)',
    "git commit --no-verify -F - <<'EOF'\nfix: x\nEOF",
  ]) {
    assert.equal(skipsHooks(command), true, command);
  }
});

test('other commands pass, also when they only mention the flag', () => {
  for (const command of [
    'git commit -m "fix: x"',
    'git commit -am "docs: explain --no-verify"',
    'git commit -m "docs: a; git push --no-verify"',
    'git commit -mnew',
    'git commit -m -n',
    'git push -n origin HEAD',
    'git log -n 3',
    'git merge --no-verify-signatures main',
    'git commit -m x -- --no-verify',
    'grep -rn -- --no-verify docs',
    'echo git push --no-verify',
    'git push # not --no-verify',
    'LEFTHOOK=1 git push',
    "git commit -F - <<'EOF'\ndocs: x\n\ngit push --no-verify isn't allowed\nEOF",
    'git commit -m "$(cat <<\'EOF\'\ndocs: say "no"\n\ngit push --no-verify\nEOF\n)"',
    '',
  ]) {
    assert.equal(skipsHooks(command), false, command);
  }
});

test('the hook blocks the command with advice, and Claude Code runs it before Bash', () => {
  const run = (command) => spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', input: JSON.stringify({ tool_input: { command } }) });
  assert.equal(run('git push').status, 0);
  const blocked = run('git push --no-verify');
  assert.equal(blocked.status, 2);
  assert.match(blocked.stderr, /fix what the hooks report/);
  const settings = JSON.parse(readFileSync(join(import.meta.dirname, '../../.claude/settings.json'), 'utf8'));
  const commands = settings.hooks.PreToolUse.filter(({ matcher }) => matcher === 'Bash').flatMap(({ hooks }) => hooks);
  assert.ok(commands.some(({ command }) => command.includes('scripts/hooks/skip-hooks-hook.mjs')));
});
