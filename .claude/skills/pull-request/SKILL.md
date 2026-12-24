---
name: pull-request
description: Rules for opening or editing a pull request. Use before `gh pr create` or `gh pr edit`.
---

# Pull request

Follow Conventional Commits in the title and the commits. Name the branch with the same types, such as `ci/faster-checks`.

## Description

- One short paragraph on why.
- Then at most 8 bullets on what changed.
- No headings, and at most 1,200 characters.

Apply the `unslop` skill to the text, write it to a file, and pass the file with `--body-file`.

## Comment

Put review notes, test results and screenshots in a comment, not in the description.
