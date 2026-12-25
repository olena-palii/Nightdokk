---
name: test-review
description: How to review changes to existing tests. Use when a diff changes, refactors, moves, or deletes tests, test helpers, or test data. Do not use for new tests, application code, or text.
---

# Test review

Find checks that the change removed, and changed tests that now pass on broken code.

Review by reading. Do not run the tests or wait for CI.

## What to read

Read the diff and the code that the changed tests cover. Open another file only to settle a specific doubt about a changed test.

## What to check

- **Changed test:** which break in the code would make it fail? Name one. If you find none, report the test. Common causes are a loop over an empty list, an expected value taken from the code under test, and a check of the message instead of the result.
- **Refactored test:** does it still check everything the old one checked? Compare the old and new checks one by one.
- **Deleted test:** which remaining test catches the same problem?
- **Changed expected value:** did the behavior change on purpose, or does the test now accept a bug?
- **Fakes and test data:** can the real code return this data?
- **Stability:** does the result depend on time, order, language, or files that only some computers have?

## Do not report

- Style, names, or a different way to write the same check.
- Missing tests, unless you can name the bug that would get through.
- Problems that existed before the change.
- Problems that the automatic checks catch.

## For every finding, describe

- The file and line.
- The break in the code that the test misses, or the reason it fails on correct code.
- The smallest fix.

## When to stop

One reviewer is enough. After a fix, check only the fix.

A review without findings is better than one with findings you are not sure of.
