---
name: code-review
description: How to review a pull request, branch, or uncommitted diff. Use for every code review.
---

# Code review

Prioritize correctness, data integrity, security, and user-visible regressions.

## Where to look

Write down the 3 to 5 guarantees the change makes, and try to disprove each one. Read beyond the diff.

- **Concurrency:** what can change between a read and a write?
- **State machine:** do all transitions stay correct?
- **Partial failure:** what is left if the operation stops halfway?
- **Data completeness:** did we get all the data the decision is based on?
- **Ordering:** what if responses arrive in another order?
- **Idempotency:** what if the operation runs twice?
- **Persistence:** what happens after a restart?
- **Integration:** do the producer and the consumer read the contract the same way?
- **Migration:** what happens to existing data?
- **User experience:** can the user see false information?

## Before reporting a finding

1. Identify the specific contract or invariant being violated.
2. Trace a concrete execution path using supported inputs and existing production callers.
3. Explain the observable consequence.
4. Verify that the change introduces the problem.
5. Look for existing guarantees that disprove the finding.
6. Confirm that fixing it is within the scope of this pull request.

Rare scenarios deserve attention when their consequences are severe, irreversible, or involve data integrity.

## Do not report

- Hypothetical future requirements.
- Unsupported inputs already excluded by the contract.
- Defensive programming without a demonstrated failure.
- Personal style preferences.
- Speculative abstractions or premature optimizations.
- Issues already covered by automatic checks.
- Pre-existing problems unrelated to the change.
- Missing tests without a specific meaningful risk.

## For every finding, describe

- The affected file and line.
- The concrete triggering scenario.
- The observable impact.
- A minimal direction for correction.
- Any assumption you made.

Prefer a clean review over low-confidence findings.
