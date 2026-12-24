---
name: pull-request
description: Rules for opening or editing a pull request. Use before `gh pr create` or `gh pr edit`.
---

# Pull request

- **Branch:** `type/short-summary`, such as `ci/faster-checks`.
- **Title:** `type(scope): summary`, at most 100 characters. The scope is optional, `!` marks a breaking change. Do not include a ticket key.
- **Description:** one short paragraph on why, then at most 8 bullets on what changed. No headings, at most 1,200 characters. Write it to a file and pass it with `--body-file`.
- **Types:** feat, fix, perf, refactor, docs, test, build, ci, chore, revert.
- **Comment:** put review notes, test results and screenshots in a comment, not in the description.
