import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkMessage } from './commit-message.mjs';

test('a Conventional Commits first line passes, whatever the body says', () => {
  assert.deepEqual(checkMessage('ci: split the job\n\nWhy it was slow.\n'), []);
  assert.deepEqual(checkMessage('\n# Please enter the commit message\nfeat(boards): add item keys\n'), []);
});

test('other first lines are rejected with a reason', () => {
  assert.match(checkMessage('Split the job\n\nci: split the job\n')[0], /type\(scope\): summary/);
  assert.match(checkMessage('wip').join(), /type\(scope\): summary/);
  assert.match(checkMessage('Merge the two lists').join(), /type\(scope\): summary/);
  assert.match(checkMessage('Revert the last change').join(), /type\(scope\): summary/);
  assert.match(checkMessage('# only a comment\n').join(), /type\(scope\): summary/);
  assert.match(checkMessage('feat: add keys ND-123').join(), /ticket key/);
});

test('the messages git writes itself pass', () => {
  for (const message of [
    "Merge branch 'main' into ci/faster-checks",
    "Merge branch 'main' of github.com:olena-palii/Nightdokk",
    "Merge remote-tracking branch 'origin/main'",
    "Merge tag 'v1'",
    "Merge commit '829b1ad'",
    'Revert "ci: split the job"\n\nThis reverts commit 829b1ad.',
    'Reapply "ci: split the job"',
    'fixup! ci: split the job',
    'squash! ci: split the job',
    'amend! ci: split the job',
  ]) {
    assert.deepEqual(checkMessage(message), [], message);
  }
});
