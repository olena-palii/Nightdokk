# Agents review the change

Status: approved. Built in the prototype, not yet in the product (`independent-review` and `review-comments` in the [roadmap](../roadmap.md)). [One agent does a run](simple-run.md) changed who decides on a finding.

## Goal

Before a result comes to you, other agents look for mistakes in it. The run agent fixes each one or writes why not.

## Why

Checks find only what they test. An agent rarely sees its own mistakes. Today you are the first one who reads the change, so you find what another agent could have found.

**Decision:** approved

## Words

- **Run:** the work of agents on one task.
- **Run agent:** the agent that changes the code.
- **Review agent:** an agent that looks for mistakes in the change and changes nothing.
- **Finding:** one mistake that a review agent found.

## Design

### Where the review stands

```mermaid
flowchart TD
    A["The run agent works"] --> B["GitHub checks the change"]
    B -->|"green"| C["The review agents that fit<br/>read the change"]
    C -->|"all findings together"| A
    C -->|"nothing left to fix"| D["You review the result"]
```

*From the work to your review.*

The review starts by itself when the checks are green. A run has no review only when no review step fits the change, or when [you decide so](#when-a-review-could-not-finish). It then says so.

If the change is different after the review, also after your own remarks, it is reviewed again.

**Decision:** approved

### Who reviews

![A run whose change is being reviewed](agent-review/reviewing.png)

*Added: **the review** and who does it.*

You set the review agents in Agent setup, as in the prototype. For each one you choose the AI, and for which areas of the project and which sizes of a change it starts. We begin with the reviews you already use today: Codex for the backend, Gemini for larger changes elsewhere.

- A review agent gets your task, the change and the rules of the project.
- It does not read how the run agent worked, only the result.

**Decision:** approved

### What happens to a finding

Every finding is saved, also a small one. The run agent gets them when all review agents have finished.

| Who | What they do |
| --- | --- |
| Review agent | Says what is wrong, and suggests how serious it is, from P0 (most serious) to P4 |
| Run agent | Fixes each finding, or writes why not |
| You or the manager | See before the approval what was not fixed and why |

[One agent does a run](simple-run.md#answers-to-the-review) says more about this.

**Decision:** approved

### Review after a fix

The next review does not start from zero. The review agent looks at two things:

- Is each earlier finding really fixed? If not, the same finding is open again.
- Did the fix break something new?

It does not bring up again what is already decided. The review is over when every finding has a decision, and everything to fix now is fixed.

**Decision:** approved

### Findings on GitHub

Each finding is also a comment on the pull request, next to the line it is about. When it is fixed or decided, the comment gets the answer and is marked as resolved.

At the end one comment sums up the review: what was found, what was fixed, and what was left and why.

If you do not agree with an answer, open the comment again and write why. The run then goes back to work.

**Decision:** approved

### When a review could not finish

![A run that asks what to do without a review](agent-review/not-finished.png)

*Added: **the question** and its three answers.*

| What happened | What the run does |
| --- | --- |
| The usage limit of the AI is reached | Waits, and goes on by itself, or [the fallback](fallback-model.md) takes over if you chose one |
| The review agent crashed or gave no clear answer | Tries again by itself, at most 3 times, then asks you |
| The AI is signed out | Asks you, and goes on after the sign-in |

Only you can continue without a review. The run then shows that nobody reviewed it. No other AI takes over the review by itself, except [the fallback you chose](fallback-model.md).

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The review agent finds a mistake where there is none, and the work goes round for nothing | The run agent can say that it is not a problem. The number of rounds has a limit |
| Both agents miss a mistake | You or the manager still look at the result before it is approved |
| Text in the change tricks the review agent into saying that all is well | The rules of the review come from the project as it was before the change |

**Decision:** approved

## Limitations

- Each round takes some minutes longer and uses tokens of a second AI.
- A review agent starts by area and size, not yet by single files.
- The review agent reads the change. It does not click through the program.
- The project is public, so everyone can read the findings on GitHub.

**Decision:** approved
