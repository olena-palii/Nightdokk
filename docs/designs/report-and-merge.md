# Report and merge

Status: approved. Built in the prototype, not yet in the product (`run-report` and `merge-run` in the [roadmap](../roadmap.md)). [One agent does a run](simple-run.md) added who writes the report. [Proof in the report](report-proof.md) changed how the report shows Done when and pictures.

## Goal

A finished run shows you a short report: what changed, what was left out, and how it was checked. One press approves it, and the change becomes part of the project.

## Why

Today you have to read the change itself to know whether it is good. An approval only closes the run, and you still merge on GitHub by hand.

**Decision:** approved

## Words

- **Run:** the work of agents on one task.
- **Run agent:** the agent that does the whole work of a run.
- **Finding:** one thing that a review agent says is wrong with the change.
- **Merge:** the change becomes part of the project on GitHub.
- **Conflict:** the project changed in the same place, so the change does not fit anymore.

## Design

### Report

![The report of a finished run](report-and-merge/report.png)

*Added: the tab **Report**.*

A finished run opens with it.

| Section | What it tells you |
| --- | --- |
| What changed | The result in a few plain sentences |
| Done when | Each point of the plan, with its [proof](report-proof.md), or why it is not proven |
| Not checked | What nobody tried, and why |
| Different from the first plan | What was done in another way, and why |
| Found but not fixed | Findings that were left, with the reason. Fixed ones are not listed |

- A section with nothing to say is not there.
- Pictures of a changed screen are part of a proof. A script of the project takes them, not an agent.
- After **Request changes**, the report starts with **Since your request**.

**Decision:** approved

### What the report is based on

An agent may describe its work better than it is. So the run agent does not write everything:

| Who | What |
| --- | --- |
| The system | The findings that were not fixed. Above the tabs, the checks, the rounds and the size of the change |
| The run agent | All other sections |

The run agent cannot leave out a finding or a failed check. A point of Done when without proof shows **Not proven**.

**Decision:** approved

### Approve and merge

![The button that approves and merges](report-and-merge/approve.png)

*Changed: **Approve & merge** instead of **Approve**.*

A press approves the result and merges it at once. No agent takes part in it.

- Only the version that the report describes is merged.
- You can approve even when a point of Done when is not proven.
- A second press changes nothing.
- A manager that may approve reads the same report and merges the same way.

**Decision:** approved

### When the merge does not work

The run says why:

| What happened | What the run does |
| --- | --- |
| A conflict appeared | See below |
| The change is not the one you approved | Is checked and reviewed again, and comes back |
| A check fails, or there is a new comment on GitHub | Goes back to work, and comes back |
| GitHub does not answer | Tries again by itself. Your approval counts |
| GitHub refuses, such as without checks | Waits for you and shows the reason |

After a restart, the system first looks on GitHub whether the change is already merged.

**Decision:** approved

### When a conflict appears

| Who approves | What happens |
| --- | --- |
| Always you | You press **Fix conflict**. After the checks and the review, the run comes back to you |
| A manager may approve | The manager has it fixed. After the checks and the review, it looks at the fix and merges |

Without a conflict, your approval merges at once, also when the project has changed since the checks.

**Decision:** approved

### After the merge

The run is Done and says who approved it. Its report stays, so you can read later what was changed and why.

- The next runs start from the project with this change.
- Findings left for later stay in the report. They do not become tasks by themselves.
- The project folder on your computer does not change. You update it yourself.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The report sounds good, but the result is wrong | Findings and checks come from the system itself. You can open the change, and a remark sends the run back |
| Two changes are fine alone, but break something together | The checks of the next run fail then, and you see it there |
| You approve by mistake | The change is in the project. A new task takes it out again |

**Decision:** approved

## Limitations

- The report does not let you try the changed program.
- The report is written in English.
- Merging does not update the program that is running on your computer.
- Several runs cannot be approved with one press.

**Decision:** approved
