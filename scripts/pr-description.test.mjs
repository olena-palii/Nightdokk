import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_BULLETS, MAX_LENGTH, checkDescription, dropAttribution } from './pr-description.mjs';

const why = "CI ran again on main after every merge, which cost 40% of the month's minutes.";

test('a paragraph on why, with or without bullets on what changed, passes', () => {
  assert.deepEqual(checkDescription(why), []);
  assert.deepEqual(
    checkDescription(
      `${why}\n\n- Run CI on pull requests only.\n- Skip drafts.\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)`,
    ),
    [],
  );
  assert.deepEqual(checkDescription(`${why}\n\n\`\`\`sh\n# a comment in code is not a heading\nnpm run check\n\`\`\``), []);
});

test('other descriptions are rejected with a reason', () => {
  assert.match(checkDescription('  \n').join(), /paragraph on why/);
  assert.match(checkDescription(`## Summary\n${why}`).join(), /headings/);
  assert.match(checkDescription('- Run CI on pull requests only.').join(), /Start with a short paragraph/);
  const bullets = Array.from({ length: MAX_BULLETS + 1 }, (_, i) => `- change ${i}`).join('\n');
  assert.match(checkDescription(`${why}\n\n${bullets}`).join(), /bullets; it has 9/);
  assert.match(checkDescription(`${why} ${'a'.repeat(MAX_LENGTH)}`).join(), /1200 characters/);
});

test('attribution lines are dropped, not checked', () => {
  const generated = '🤖 Generated with [Claude Code](https://claude.com/claude-code)';
  const body = `${why}\n\n- Skip drafts.\n\n${generated}\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n`;
  assert.equal(dropAttribution(body), `${why}\n\n- Skip drafts.\n`);
  assert.deepEqual(checkDescription(`${why}\n${'a'.repeat(MAX_LENGTH - why.length - 1)}\n\n${generated}`), []);
});
