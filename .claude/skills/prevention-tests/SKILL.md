---
name: prevention-tests
description: How to test for a whole class of bugs instead of one case at a time. Use when a similar bug was already fixed before, once or many times, or when you write another test like the ones from earlier fixes. Use it from the first bug if it involves the order of events, a failure halfway, or lost data. Also use when asked why the tests missed a bug.
---

# Prevention tests

A test of the fixed case catches only the same bug again. Write a test that runs the real code and also catches the similar bugs nobody has reported yet.

If two fixes have failed to protect the same guarantee and the design has not changed since, follow the `designing-complex-logic` skill first.

If you were only asked why the tests missed a bug, answer with steps 1 to 3, change nothing, and offer the rest.

Do steps 1 to 3 before you write the test.

1. **Gap.** Say why the existing tests passed with the bug in the code. For example, no test tried this order, a fake could not fail this way, or a check was too weak.
2. **Rule.** Write one sentence that the bug broke and that must hold for every case. "A cancel wins over anything that happens at the same moment" is a rule. "A cancel during a start is saved" is only the fixed case. If similar bugs or tests came before, the rule must cover them too.
3. **Similar places.** Search for every caller of the broken code, then for other code that must follow the same rule. List each place that can break it, with its file. Fix those that belong to this task, once in shared code where possible. Tell the user about the others, and add those that already go wrong to `docs/known-issues.md`. Leave them out of the test, and do not weaken the rule for them.
4. **Prevention.** If a type or a simpler design can make the bug impossible, do that first. Then pick the cheapest check that covers the rest of the rule and closes the gap from step 1. Follow the `writing-tests` skill. A model from the `modeling-a-design` skill tests a design, not the code, so it does not count as this check.
   - **Actions that overlap or fail halfway:** a property test that runs the real code with the actions and failures in different orders. See the next section.
   - **A crash or a rollback:** a test that really stops the process or rolls back the transaction. An exception also runs cleanup code that a crash skips.
   - **Pure logic with a rule for every input:** a property test with generated inputs.
   - **A short list of cases:** one test that runs through all of them.
   - **Code that must never be written:** a static check.
5. **Proof.** Put the bug back and see the test fail. If the fix is too large to undo, remove the check that fixes the bug. Restore the fix, then break the same rule in each similar place from step 3, one at a time, or in another way if there is none. If the test misses a break, return to step 4, or say which other code still protects the rule. Restore the code.

## A test that tries different orders

- **Order.** The test decides when each action runs, so that a failed order can be repeated. Give each action its own thread, let one run at a time, and switch before each external call, transaction, lock, and wait.
- **Scenarios.** Try every order of two actions and every pair of failures. Generate the longer scenarios.
- **Check.** Check the rule after each step, or at the end if it holds only then.
- **Nobody helps.** Also run scenarios in which nobody cancels or repairs anything afterwards, because a later action can hide a session that is stuck. Then run the background work and check that nothing waits for ever.
- **Place.** When the test needs a database, put it next to the other backend tests. `backend/tests/properties/` is only for pure logic.

## Limits and report

If the rule has no other case, a test of the fixed case is enough. In step 5, only put the bug back. If no reliable test can reach the bug, say so instead of writing a weak one.

A property test covers only the actions and failures it includes, and generated cases are only some of all cases. Say what the test leaves out, and do not claim that the bug is impossible.

Put the gap, the rule, the similar places, and the proof in a comment on the pull request, or in your answer if there is none.
