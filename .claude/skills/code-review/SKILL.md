---
name: code-review
description: Review a pull request, branch, or uncommitted diff. Use when asked to review a change.
---

# Code review

Look for real scenarios in which the product behaves wrongly, not for flaws in the code. Prioritize correctness, data integrity, security, and user-visible regressions.

1. Write down the 3 to 5 guarantees the change makes, and try to disprove each one.
2. Read beyond the diff: who calls the code, where its data comes from, who else can change it, where it is stored, who uses the result, and what other layers already guarantee.
3. Trace the execution where conditions change: concurrency, state transitions, partial failure, incomplete data, ordering, repeated operations, restarts, contracts between producer and consumer, migration of existing data, and false information shown to the user.
4. Try to disprove each finding: a type, a transaction, a contract, or another layer may already prevent it.

Report a finding only if it is:

- **Reachable:** supported use can cause it.
- **Concrete:** you can describe the exact sequence of events.
- **Impactful:** you can say what the user or the system loses.
- **Introduced** by this change.
- **Actionable:** the author can tell what to fix, within the scope of this pull request.

Rare scenarios count when their consequences are severe, irreversible, or involve data integrity.

Do not report hypothetical future requirements, input the contract excludes, defensive programming without a demonstrated failure, style preferences, speculative abstractions, premature optimizations, issues that automatic checks cover, or missing tests without a specific risk.

For each finding give the file and line, the triggering scenario, the impact, and a minimal direction for a fix. State your assumptions. Prefer a clean review over low-confidence findings.
