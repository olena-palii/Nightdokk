# Who approves finished work

Status: approved. Built in the prototype, not yet in the product (`manager-approval` in the [roadmap](../roadmap.md)). Since [Setup of a project](project-setup.md), **Who decides** is one setting of a project, not one of each manager.

## Goal

For each project, you choose who approves its finished runs: always you, always the agents, or the agents with the risky ones left to you.

## Why

Every finished run waits until someone approves it. If that is always you, the work stops whenever you are away. If it is always the manager, you may miss a decision you wanted to make.

**Decision:** approved

## Words

- **Manager:** the agent that leads a board and starts runs for its tasks.
- **Run:** the work of agents on one task. A finished run has a result that waits for approval.
- **Merge:** the change becomes part of the project.

## Design

### Three positions

It is the setting **Who decides** on the page [Project setup](project-setup.md). A press on a position changes it at once, for this project only.

| Position | What it means |
| --- | --- |
| Always you | Every finished run waits for you. Its manager [looks at it first](run-messages.md#when-only-you-may-approve) and can send it back |
| Auto | The manager decides about a run, unless it has [a reason to leave it to you](#what-auto-leaves-to-you) |
| Always the agents | The manager decides about every finished run, and leaves none to you |

- A new project starts with Auto.
- Only you can change the setting. An agent cannot.
- A run without a manager always waits for you.

**Decision:** approved

### What Auto leaves to you

The list is in [Setup of a project](project-setup.md#what-auto-leaves-to-you).

**Decision:** approved

### How a run is decided

```mermaid
flowchart TD
    A["A finished run waits in review"] -->|"Auto or Always the agents"| B["The manager checks the result"]
    A -->|"Always you"| E["The manager looks first"]
    E --> C["You check the result"]
    E -->|"Something to change"| D
    B -->|"Auto, with a reason to leave it"| C
    B --> D["Approved and merged,<br/>or sent back with corrections"]
    C --> D
```

*From a finished run to a decision.*

The manager has the same two answers as you. An approval merges the work at once, and corrections send the run back to its agents.

- The manager cannot approve while a check fails or the change conflicts with the project.
- After corrections the run comes back to review, and starts again from the top.
- You can decide any waiting run yourself, in every position. The first decision counts.

**Decision:** approved

### Run left to you

![A run that the manager left to the owner](who-approves/left-to-you.png)

*Added: **the reason of the manager**.*

When Auto leaves a run to you, the reason stands on top, so that you know what to look at. You then approve it or ask for changes, as with any run.

It waits under Ready for review until you decide. The manager goes on with tasks that do not need it.

**Decision:** approved

### Who approved a run

![Finished runs with the name of who approved them](who-approves/approved-by.png)

*Changed: **Status** names who approved each run, instead of only "Merged".*

You see here what was merged without you. A press on a run opens it. On top it says when the manager approved it and why.

**Decision:** approved

### Changing the position

The new position counts at once, also for runs that already wait in review.

| You change to | Runs that already wait |
| --- | --- |
| Always you | All stay for you, also one that the manager is checking |
| Auto | The manager checks them all, and leaves you some with a reason |
| Always the agents | The manager decides about all, also those it left to you before |

What is already merged stays merged.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The manager approves a mistake, and other work builds on it | Checks and, when a step fits, the review come first. The run says when there was none. You see who approved it, and your remark becomes a new task |
| Auto takes a risky change for a safe one | When it is not sure, it leaves the run to you. For work where a mistake is expensive, choose Always you |
| You choose Always the agents by mistake, and waiting runs are merged | The manager checks them one after another, so you can change it back before the rest |

**Decision:** approved

## Limitations

- The same setting covers designs and rollbacks. Plans and permissions have their own rules.
- A run still asks you when it reaches its limit of rounds, time or tokens.
- You cannot take an approval back. Undoing merged work is a new task, or a [rollback](project-history.md) of a change of Nightdokk.
- You cannot choose a position for one task, only for the whole project.
- Nothing marks which approved runs you have already looked at.

**Decision:** approved
