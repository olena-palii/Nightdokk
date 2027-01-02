# Proof in the report

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`run-report` in the [roadmap](../roadmap.md)). Replaces parts of [Report and merge](report-and-merge.md).

## Goal

Each point of **Done when** in a report has a short proof that you and the manager can open, or says why there is none. The design shows the same proofs.

## Why

An agent can write that all is done when it is not. Without proof you have to try the change yourself, or believe the agent.

## Words

- **Run agent:** the agent that does the work of a run and writes its report.
- **Done when:** the points that say when a task or a design is done.
- **Proof:** one sentence, and something below it that you can look at.

## Design

### The report

![The report with a proof for each point](report-proof/report.png)

*Changed: each point has its proof. **Done when** replaces **Acceptance criteria** and **Before and after**.*

The run agent writes the report and puts the proof of each point into it. There is no second list to look at.

### What counts as proof

| What was changed | What you see |
| --- | --- |
| A screen | Pictures before and after |
| How something works | The name of the test and **Passed** |
| Something that was tried out | A small table, such as the result with two models |
| A text | The changed place |

- The sentence above says what it shows. A sentence alone is no proof.
- A table has at most 10 rows.
- A log is never in the report, only behind a link.

The system looks itself whether a named test exists and has passed.

### When there is no proof

Some things cannot be proven, for example that a text is easy to understand. Then the agent writes why, and how you can look at it yourself. The point shows **Not proven**.

If proof or reason is missing, the system sends the report back to the agent, at most 3 times. After that the point shows **Not proven, no reason given**.

If the manager cannot check such a point itself, it leaves the run to you.

### From the run to the design

![The proofs on the page of a design](report-proof/design.png)

*Changed: each proof comes from a run, and its number opens that run.*

```mermaid
flowchart TD
  A[The design says what must be true] --> B[Each task names its points of the design]
  B --> C[The run proves them in its report]
  C --> D[The manager or you approve the run or send it back]
  D --> E[The design shows the proof at its point]
```

*One proof on its way. It is made once and never copied.*

Approving a run accepts its proofs, so the button **Accept** goes away. If a point needs several tasks, the last one proves it for all. The design is finished when each point has an accepted proof.

### Pictures before and after

![Two pictures of the same screen with a handle](report-proof/before-after.png)

*Changed: real pictures, for a computer and for a phone. You drag the handle between before and after, as you know it.*

- The agent says which pages it changed, and what to open on them.
- The system takes both pictures the same way: same data, same size.
- A new page has only **After**.
- On your phone, the phone comes first. The computer picture moves sideways.

The agent, the review agents and the manager see the same pictures as you.

### Who takes them

Each project has a small script that starts its program with made-up data, and takes a picture of a page. The system runs it in a container without internet, once without the change and once with it.

So the agent cannot make nicer pictures itself. If the change alters the script, both pictures come from the new one.

A project without a script has no pictures. Then a test is the proof, or the point is **Not proven**. The lead suggests a task to write one.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The agent names a test that does not check the point | The review agents look for this. Without a review, whoever approves does |
| The agent leaves out a page that it changed | The system names changed pages without pictures, where the script can tell |
| The pictures make each round slower | Only pages that the agent names are taken, and only when a screen was changed |

## Limitations

- Movement, such as an animation, is not shown in the pictures.
- The pictures show made-up data, not yours.
- A game or a desktop program needs a script of its own kind.
