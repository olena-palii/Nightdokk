---
name: code-review
description: How to review code in a pull request, branch, or uncommitted diff. Use for every change to code, including new tests. Do not use for a diff that only changes existing tests or text.
---

# Code review

Prioritize correctness, data integrity, security, and user-visible regressions.

Review by reading. Do not run the test suite, CI does. Run one small script only when reading cannot settle whether a problem loses data or opens a security hole.

## Where to look

Write down the 3 to 5 guarantees the change makes, and try to disprove each one. Read the code that calls the changed code and the code that uses its result, not only the diff.

- **Concurrency:** what can change between a read and a write?
- **State machine:** is every transition still correct?
- **Partial failure:** what is left if the operation stops halfway?
- **Data completeness:** does the code have all the data it needs for the decision?
- **Ordering:** what if responses arrive in another order?
- **Idempotency:** what if the operation runs twice?
- **Persistence:** what happens after a restart?
- **Shutdown:** what is still running when the app stops, and what does it use?
- **Lost side effect:** what did the old code also do, and who relies on it?
- **Growth:** which frequent query reads the whole of a table that keeps growing?
- **Integration:** do the producer and the consumer read the contract the same way?
- **Migration:** what happens to existing data?
- **User experience:** can the user see false information?
- **Tests:** which break in the code would make each new or changed test fail? Work it out by reading.

## Before reporting a finding

1. Name the guarantee that the change breaks.
2. Trace the exact steps that lead to the problem, with supported input and callers that exist in production.
3. Explain the consequence for the user or the system.
4. Check in the diff that the change introduces the problem.
5. Look for a type, a transaction, or a contract that already prevents the problem.
6. Confirm that fixing it is within the scope of this pull request.

Report a rare scenario when its consequence is severe, cannot be undone, or damages data.

## Do not report

- Requirements that may appear later.
- Input that the contract excludes.
- Missing protection against a failure whose steps you cannot trace in the code.
- Style preferences.
- Abstractions or optimizations that nothing needs yet.
- Problems that the automatic checks catch.
- Problems that existed before the change.
- Missing tests, unless you can name the risk.

## For every finding, describe

- The file and line.
- The steps that lead to the problem.
- The consequence.
- The smallest fix.
- Your assumptions.

A review without findings is better than one with findings you are not sure of.
