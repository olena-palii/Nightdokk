# Pull request and checks of a run

Status: approved on 1 January 2027. The first step, `stage-loops`, is built. The rest is built in this order: `pr-create`, `pr-status`, `pr-problems`, then `merge-run` in the [roadmap](../roadmap.md).

## Goal

When the agent has finished the work, the run opens its pull request on GitHub and waits until GitHub's checks are green. Problems go back to the agent, not to you.

## Why

Today finished work stays on your computer, and you publish it by hand. You also pass on every failed check and every conflict yourself. A run can do this without you.

**Decision:** approved

## Words

- **Run:** the work of agents on one task.
- **Pull request:** the change on GitHub, before it becomes part of the project.
- **Checks:** the tests that GitHub starts by itself for every pull request.
- **Conflict:** the project changed in the same place, so the change does not fit anymore.
- **Round:** one pass through the work. Each time the work is sent back, a new round starts.

## Design

### From work to your review

```mermaid
flowchart TD
    A["The agent works"] --> B["The run opens<br/>its pull request"]
    B --> C["GitHub checks the change"]
    C -->|"all in order"| D["You review the result"]
    C -->|"a problem"| A
```

*From the task to your review.*

You start the run and come back when the result is ready. In between, the agent fixes problems itself, and the run asks you only when it needs a decision.

The same agent gets the problem and continues its conversation, so it knows what it did and why.

**Decision:** approved

### Pull request of a run

![A run that waits for the checks of its pull request](pull-request-and-checks/waiting.png)

*Added: 1. **the pull request**, 2. **the wait for the checks**, 3. **how many checks passed**.*

A press on the number opens the pull request on GitHub.

- Each run has one pull request. Later rounds add to it.
- A run starts from the newest project on GitHub, not from your folder.
- When nothing had to change, the run is Done and opens none.
- If you merge it on GitHub, the run is Done.
- If you close it there, the run is Cancelled. Cancelling the run closes it too.

**Decision:** approved

### What must be in order

![A run whose check failed](pull-request-and-checks/sent-back.png)

*Added: **why the run went back to work**.*

| Must be true | If not, the agent |
| --- | --- |
| All checks are green | reads what failed and fixes it |
| There is no conflict | takes in the newest project and resolves the conflict |
| No comment is open | fixes it, or answers why not |

- Problems found together make one round.
- If a conflict needs a decision, such as two different behaviors, the agent asks you.

**Decision:** approved

### Your comments on GitHub

You can also review on GitHub. Your comments there send the run back to work, also when it already waits for your review.

Each comment gets an answer, and is then marked as resolved. If you do not agree, open the comment again and write why.

- Work starts five minutes after your last comment, so they make one round.
- Comments of people who cannot change the project start nothing.

**Decision:** approved

### Conflict while the run waits for you

![A finished run with a conflict](pull-request-and-checks/conflict.png)

*Added: **Fix conflict**.*

After each merge, other finished runs may get a conflict. They wait for you and do not start again by themselves. Otherwise every merge would set all of them to work.

You, or a manager that may approve for you, press **Fix conflict**. The run goes back to work, passes the checks again and returns to you. It cannot be merged before that.

**Decision:** approved

### When the run cannot go on

![A run that asks whether to continue without checks](pull-request-and-checks/without-checks.png)

*Added: **the question** and its three answers.*

| What happened | What the run does |
| --- | --- |
| GitHub cannot be reached | Waits, and goes on by itself |
| A check broke, but not because of the change | Starts it again once, then asks you |
| GitHub cannot start the checks, or the project has none | Asks you |
| The sign-in to GitHub, Claude or Codex is missing | Asks you, and goes on after the sign-in |

**Continue without checks** counts for this round only. The review starts, and the checks never look passed. If GitHub then refuses to merge, press **Check again** on the run. **Stop the run** cancels it and closes its pull request.

**Decision:** approved

### No more checks on your computer

Today the system checks its own project in a container on your computer. This goes away, and GitHub does it for all projects.

- Your computer has more room for agents.
- GitHub checks more than the container does today.
- An agent may still run tests while it works.
- While a run waits for GitHub, another one may start.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The project is public, so everyone can see the change before you read it | Each change is searched for passwords and keys first. If one is found, nothing is sent, and the agent removes it |
| A stranger writes a comment to trick the agent | Only comments of people who may change the project start work |
| An agent makes the checks green by weakening a test | You see changed tests in the pull request. Later another agent also reviews the change |

**Decision:** approved

## Limitations

- There is no Approve yet. You merge on GitHub, and that makes the run Done.
- The run may notice a change on GitHub up to five minutes later.
- Pull requests and answers appear on GitHub under your name.
- A run without rounds left fails. Asking you instead has its own design.
- **G2 Review** in the pictures, the review by agents, has its own design.

**Decision:** approved

## Questions

Answered on 1 January 2027: the suggestion of each question is accepted.

1. Should a run start from the newest project on GitHub, instead of what is open in your folder? **Suggestion:** Yes. Otherwise your own unfinished work would become part of the pull request. **Changes:** [Pull request of a run](#pull-request-of-a-run)
2. When should your comments on GitHub start the work? **Suggestion:** Five minutes after your last one, so that you can write several. The other way is a button here, but then the run waits for you. **Changes:** [Your comments on GitHub](#your-comments-on-github)
3. What should a run do when the project has no checks at all? **Suggestion:** Ask you each time, as when GitHub cannot start them. Then unchecked work never looks checked. **Changes:** [When the run cannot go on](#when-the-run-cannot-go-on)
