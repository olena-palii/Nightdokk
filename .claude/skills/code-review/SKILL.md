---
name: code-review
description: Review a pull request, branch, or uncommitted diff for real failures. Use when asked to review a change.
---

# Code review

Look for critical failures first: lost or corrupted data, a security hole, a broken main flow, or false information shown to the user. Spend the time there, and do not mention trifles at all.

1. Write down the 3 to 5 things the change promises, and try to break each one.
2. Read beyond the diff: who calls the code, where its data comes from, who else changes that data, and who uses the result.
3. Trace what happens when:
   - something changes between a read and the write that relies on it
   - the operation stops halfway, runs twice, or the app restarts
   - responses arrive in another order, or a limit cuts the data off
   - data saved before the change is read after it
4. Try to disprove each finding: a type, a transaction, a contract, or another layer may already prevent it.

Report a finding only if all of these hold:

- Supported use can reach it, and you can name the exact steps. A rare case counts when it loses data or cannot be undone.
- The user or the system loses something that matters.
- This change causes it.
- The author can fix it in this pull request.

Leave out style, future needs, input the contract forbids, and what the automatic checks catch.

Put the most severe finding first. For each, give the file and line, the steps, the consequence, and the direction of a fix. Say what you assumed. No findings is a good result.
