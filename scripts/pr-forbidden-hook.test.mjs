import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { blockReason } from './pr-forbidden-hook.mjs';

const HOOK = fileURLToPath(new URL('./pr-forbidden-hook.mjs', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'pr-forbidden-'));
const list = join(folder, 'phrases.txt');
writeFileSync(list, '# private\nAcme Rocket\n');
const note = join(folder, 'message.txt');
writeFileSync(note, 'Invented note: rewrite it.\n');
const missing = join(folder, 'absent.txt');

after(() => rmSync(folder, { recursive: true, force: true }));

const event = (command) => ({ tool_input: { command }, cwd: folder });
const run = (input, file = list) =>
  spawnSync('node', [HOOK], {
    input: JSON.stringify(input),
    encoding: 'utf8',
    env: { ...process.env, NIGHTDOKK_FORBIDDEN_PHRASES: file, NIGHTDOKK_FORBIDDEN_MESSAGE: note },
  });

test('a mention in the title blocks gh pr create and names the title', () => {
  const result = run(event('gh pr create --title "feat: add acme-rocket support" --body-file body.md'));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Forbidden mention of "Acme Rocket" in PR title\n/);
  assert.match(result.stderr, /Invented note: rewrite it\./);
});

test('a mention in a heredoc body blocks gh pr edit and names the description line', () => {
  const body = "cat > body.md <<'EOF'\nWhy.\n\n- as in AcmeRocket\nEOF\ngh pr edit 5 --body-file body.md";
  const result = run(event(body));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /in PR description, line 4/);
});

test('a mention in an existing body file blocks the command', () => {
  writeFileSync(join(folder, 'body.md'), 'Why.\n\nlike Acme_Rocket\n');
  const result = run(event('gh pr create --title "feat: x" --body-file body.md'));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /in PR description/);
});

test('a clean pull request and other commands pass', () => {
  assert.equal(run(event('gh pr create --title "feat: x" --body "Why."')).status, 0);
  assert.equal(run(event('echo Acme Rocket')).status, 0);
});

test('without the list file every command passes', () => {
  assert.equal(run(event('gh pr create --title "feat: acme rocket"'), missing).status, 0);
});

test('blockReason does nothing for a command that is not a pull request command', () => {
  assert.equal(
    blockReason(event('git status'), () => assert.fail('must not run')),
    null,
  );
});
