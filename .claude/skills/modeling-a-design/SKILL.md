---
name: modeling-a-design
description: How to build a small program that tries every order of a design's steps. Use when the designing-complex-logic skill asks for a model, or before adding or changing a design model. Do not use it to test code.
---

# Modeling a design

A model shows whether a design keeps its guarantees in every order of events, before you write the code. It is a separate program and imports none of the application's code, so it says nothing about whether the code is right. Tests on the real code check that.

Start from the guarantees and the list of actions that the `designing-complex-logic` skill asks for. If the project already has a model of this logic, change that one.

1. **State.** Keep only what decides whether a guarantee holds, such as the saved state of the session and which containers run. Every extra field multiplies the number of states.
2. **Steps.** Write each action as steps, and split it wherever another action can come in between, such as before a database write or an external call. Every action from the list is in the model.
3. **Failures.** Let every external call and database write fail. Include a call that did its work but reported a failure, failed cleanup, failures that repeat until the retries run out, recovery after that, and restarts. Limit how many failures one run may have, so that the search ends.
4. **Guarantees.** Follow the `writing-guarantees` skill if you add or change one. Check each one in every state. Check separately what must be true in the end, when no step is left, such as "nothing waits forever".
5. **Search.** Start from the first state, follow every possible step, and remember the states already seen. For a broken guarantee, print the steps that lead to it.
6. **Proof.** Give each protection of the design a switch. Turn them off one at a time and check that the model finds a broken guarantee each time. Also check that the search saw many states, because an empty search passes too.
7. **Limits.** Say what the model leaves out, and why, in a comment on the pull request.

## Where models live

Keep the models and their checks in a folder of their own, apart from the tests of the code. Give them their own command. The usual test run leaves them out, because only a change to a model can change its result. CI runs them only when a model or the way they are run changes.

Look in the project's documentation for the folder and the command. If the project has no models yet, set up both, add the CI condition, and document them. Write the model in a language the project already uses.

## Keeping a model true

Change the model when the design changes, before the code. When a bug or a test on the real code shows an action or a failure that the model lacks, add it.
