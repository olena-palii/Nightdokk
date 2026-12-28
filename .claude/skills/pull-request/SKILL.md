---
name: pull-request
description: Rules for opening or editing a pull request. Use before `gh pr create` or `gh pr edit`.
---

# Pull request

Follow Conventional Commits in the title and the commits. Name the branch with the same types, such as `ci/faster-checks`.

## Description

- One short paragraph on why.
- Then at most 8 bullets: what changed, then the limits, if there are any.
- No headings, and at most 1,200 characters.

### Limits

The review agents read the description and respect the limits in it. Add them before the first review. Write one bullet for each kind that applies, and start it with the exact label:

- `Out of scope:` work that this pull request does not do.
- `Known limits:` what does not work yet.
- `Accepted limits:` rare cases that stay without handling on purpose.

Name the exact case and the reason, such as "Accepted limits: if four versions in a row fail, the oldest copy is already deleted, because only 3 are kept". List only what the task, `SPEC.md`, `docs/known-issues.md` or the user already accepts. Never list a bug only to keep it out of the review.

When you decline a review finding, give the full reason in its thread. The next review reads it.

## Comment

Put other review notes, test results and screenshots in a comment, not in the description.
