---
name: designing-complex-logic
description: How to plan logic that can overlap or fail halfway. Use before changing code where several actions can change the same data at the same time, or where a failure between steps can leave something running, lost, or half saved. Skip it for text, styling, reads, and a single write that one transaction covers.
---

# Designing complex logic

Do steps 1 to 6 before the code.

1. **Guarantees.** Write 3 to 5 sentences that must stay true in any order of events, such as "after a successful cancel, no container runs".
2. **Actions.** Search the code for every caller that changes this data or starts, stops, or removes something that belongs to it: the user, timers, background jobs, retries that run out, a restart. Include code you do not plan to change. List each caller with its file.
3. **Resources.** List everything each action creates, also secondary things such as a proxy or a temporary file. Say who owns each one, how the owner changes, who releases it, and what happens if that fails. Check that nothing is forgotten, and that two actions cannot both do what must happen once.
4. **Results.** For each outcome, failures included, say what the caller sees, what is stored, what still runs, and whether the action can be repeated.
5. **Waiting.** Say what each action waits for, for how long, and what it blocks. Make no external calls while holding a database write lock.
6. **Model.** Prefer a design where the bad order cannot happen to one that repairs it afterwards. Build a small program that tries the orders of these steps with failures. Include failed cleanup, failures that repeat until the retries run out, recovery after that, and restarts. Compare the model with the list from step 2. Every action is in the model, and so is a failure of every external call and database write in it. For anything left out, write the reason. State its limits. Remove each protection in turn and check that the program notices.
7. **Code and tests.** Name the code behind each step of the model. Test each guarantee on the real code. Keep the model next to the tests and update both together.

When two fixes have failed to protect the same guarantee, even in different scenarios, stop. Find the assumption they share, and change the design and the model before the next fix.

After every change to the design, also one that answers a review, open this skill again and repeat steps 2 to 6. Add each reported gap to the model, also one called theoretical.

Put the guarantees and the list from step 2 in a comment on the pull request. For each action and failure, say which step of the model covers it, or why none does.
