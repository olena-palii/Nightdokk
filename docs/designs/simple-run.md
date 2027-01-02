# One agent does a run

Status: approved on 2027-01-01. Partly built in the prototype, not yet in the product (`independent-review` and `run-report` in the [roadmap](../roadmap.md)).

## Goal

One agent does the whole work of a run. Other agents review it, as many as the change needs, and whoever approves the run also sees what was not fixed and why.

## Why

Three agents and a coordinator pass the task to each other. Each one reads it again, costs tokens and can lose something. One agent keeps it all in one conversation.

## Words

- **Run:** the work of agents on one task.
- **Lead:** the agent you talk to on Home. Each project has one.
- **Manager:** the agent that leads a board and starts runs for its tasks.
- **Finding:** one thing that the review says is wrong.

## Design

### Path of a run

```mermaid
flowchart TD
    A["The run agent does the task"] --> B["Checks"]
    B --> C["The review steps that fit<br/>read the change"]
    C -->|"findings"| D["The run agent fixes them,<br/>or writes why not"]
    D --> B
    C -->|"nothing left"| E["You or the manager approve"]
```

*From the task to the approval.*

The checks stay in every run. The limits of a run count as before.

### Run agent

![The run agent in Agent setup](simple-run/setup.png)

*Changed: **one run agent** instead of a coordinator and three agents.*

| Skill | When the agent uses it |
| --- | --- |
| reproduce | Something is broken. First it writes a test that shows the problem |
| implement | In every task |
| refactor | The change works, but its code is hard to understand |

Before the work it writes a short plan: what to do, and when it is done. It asks only what it cannot find out. The manager or the lead answers first, then you.

### Review steps

![The review steps in Agent setup](simple-run/review.png)

*A profile with four **review steps**, each with its own agent, model and skills. Changed: they run at the same time.*

You add as many steps as you want. Each can have areas, such as `ui` or `docs`, and sizes of the change. It runs only when the change fits both.

- The steps that fit run at the same time, if the computer can carry them.
- When all have finished, their findings go to the run agent together, as one round.
- If no step fits, the run goes on without a review, and says so.

For example, a tiny change in documents needs no review, because the manager reads it anyway.

### Your words

One message of yours often has many topics. So the lead puts into each task:

- your sentences about this task, word for word,
- what should come out of it, in one or two sentences,
- links to the design and to your whole message.

The run agent and the reviewers read the task itself, not what someone retold.

### Answers to the review

The run agent decides about each finding and writes the reason:

| Decision | When |
| --- | --- |
| Fixed | It is a mistake in this change |
| Later | True, but not part of this task |
| Not a problem | The review is wrong, or only prefers another way |

The next review looks only at the new result. It checks that each fixed finding is really fixed and that the fix broke nothing. Each step gets the list of refused findings, so that it does not repeat them. It does not argue about them.

### Before the approval

![The report of a run with the findings that were not fixed](simple-run/report.png)

*Changed: **Found but not fixed** is now the last section of the report.*

The system writes this list, so the run agent cannot leave anything out. Whoever approves reads it:

- **The manager** checks whether each refusal fits the whole board.
- It also looks at how the problems were fixed.
- It can send a finding back to the agent, or ask the lead or you.
- **You** see the same list, and press **Request changes** if you do not agree.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The agent calls its own mistake "Not a problem" | The manager or you see every refusal with its reason before the merge |
| One long conversation, and the agent forgets something | The task, the plan and the findings are saved apart from it. It reads them again |
| The steps leave a gap, and a risky change gets no review | The run says "No review" where you or the manager approve it |
| A large task is too much for one agent | The manager splits it into several runs before the start |

## Limitations

- One run uses one AI for the work. Each review step can use another.
- The tab Decisions goes away. The report and Issues show the same.
- Code is changed only in a run. Sessions, leads and managers only read it.
- A coordinator can come back later, if Statistics shows that large tasks need it.
