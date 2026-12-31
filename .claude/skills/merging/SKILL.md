---
name: merging
description: How to bring a pull request from open to merged without the owner. Use after opening a pull request when the owner said to work autonomously, to merge it, or to finish it, and when a manager gave you the task. Do not use when the owner wants to look at the pull request first.
---

# Merging a pull request

The owner has given permission to merge in the cases that the description of this skill names. Do not ask again. Bring the pull request to the end, then go on with the next task.

## 1. Know which review comes

A review agent starts by itself when all checks are green, and looks at one exact commit.

| The pull request | Who reviews |
| --- | --- |
| Changes the backend | Codex Astra |
| Anything else of size M or larger | Gemini Helium |
| Size XS or S without the backend, or only Markdown files | Nobody. Merge when the checks are green |

The size and the area are labels that the check `Repository checks` puts on the pull request. Right after opening they are not there yet, so read them only when that check has finished. No label never means that no review comes.

## 2. Wait

If the pull request conflicts with `main`, merge `main` into it first: until then no check starts. Run the waiting in the background, and do other work meanwhile.

- **With a review:** `<folder of this skill>/wait-for-review.sh <pull request> <full commit hash>`. It ends when the agent has answered, a check has failed, there is a conflict, or an hour has passed. Read what it printed: only an answer for this commit counts as a review.
- **Without a review:** `gh pr checks <pull request> --watch --fail-fast`.

If a check fails, find the cause and fix it. Run a check again without a change only if the failure has nothing to do with the pull request, and say so in a comment.

If no review came within an hour, look at whether a check still runs or a thread is still open. If neither, tell the owner, and go on with other work.

## 3. Answer every finding

Check first whether the finding is true. Then do one of these:

- **It is a real problem:** fix it, with a test that fails without the fix. Look for the same mistake elsewhere in the change.
- **It is not a problem, or too rare to handle:** say why in the thread. If it is a limit that stays, add it to the description as `Accepted limits:`. The next review reads both.
- **It is real, but not part of this change:** say so, and add it to `docs/known-issues.md`.

Push all fixes together. Then answer in each thread what you did, and resolve it. A new review comes only when every thread is resolved and the checks are green again. Wait for it as before.

If you declined every finding and changed nothing, no new review is needed.

When a third review still finds new real problems, stop fixing one at a time. Look for the assumption they share and change that, or make the pull request smaller.

## 4. Merge

Merge when all of this is true:

- The checks of the last commit are green.
- The review of the last commit found no problem, or you declined all it found, or no review comes.
- Every thread is resolved.
- The description still says what the change does.

```bash
gh pr merge <pull request> --squash --match-head-commit <full commit hash>
```

If `main` has changed the same code meanwhile, merge `main` into the branch first, and wait for the checks and the review again. Never rebase or force-push.

Afterwards check that it is merged, and tell in one sentence what the owner has now.

## When to ask first

Ask the owner before you merge only when:

- it would delete or change data that cannot be brought back, and no approved design says so
- it makes something less secure
- it changes what the owner has decided
- the owner said to wait

Go on with other work while you wait for the answer.
