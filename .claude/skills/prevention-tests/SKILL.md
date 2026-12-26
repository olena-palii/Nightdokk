---
name: prevention-tests
description: How to test for a whole class of bugs instead of one case at a time. Use when a similar bug was already fixed before, once or many times, or when you write another test like the ones from earlier fixes. Use it from the first bug if it involves the order of events, a failure halfway, or lost data. Also use when asked why the tests missed a bug.
---

# Prevention tests

A test of the fixed case catches only the same bug again. Write a test that also catches the similar bugs nobody has reported yet.

If two fixes have failed to protect the same guarantee, follow the `designing-complex-logic` skill first.

1. **Gap.** Say why the existing tests missed the bug. If that is all you were asked, stop here.
2. **Rule.** Write one sentence that the bug broke and that must hold for every case. "A cancel wins over anything that happens at the same moment" is a rule. "A cancel during a start is saved" is only the fixed case.
3. **Similar places.** Find where else the rule can break.
4. **Prevention.** Make the bug impossible if a simpler design can. Otherwise test the rule on the real code, following the `writing-tests` skill.
5. **Proof.** Prove that the test can fail by breaking the code.

Say what the test does not cover.
