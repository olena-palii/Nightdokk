# Who checks and approves designs

Status: approved on 2027-01-01. The setting is built in the prototype, not in the product (`design-approval` in the [roadmap](../roadmap.md)).

## Goal

Every design is checked by an agent that did not write it. You choose whether you or the project lead approves it. With Auto you get only what is doubtful.

## Why

If every design waits for you, work stops while you are away. If nobody checks a design, its gaps turn into wrong work.

## Words

- **Project lead:** the manager that you talk with about a whole project.
- **Board manager:** the manager that leads the tasks of one board.
- **Design reviewer:** a helper agent that the lead and the managers call to check a design.

## Design

### From an idea to an approved design

```mermaid
flowchart TD
  A[The lead or a board manager writes the design] --> B[The design reviewer checks it]
  B -->|Found something, at most twice| A
  B -->|Nothing left, or no agreement| C[The lead decides]
  C -->|Doubtful| D[You decide]
  C -->|Clear| E[Work starts]
  D --> E
```

*With the setting Auto.*

The system shows a design to nobody for approval before the reviewer has checked it. Something simple that you ask for becomes a task without a design and starts at once.

### What the reviewer checks

The reviewer has not seen your conversation, so it notices what only the writer understands. It looks for:

- places that it cannot explain in its own words
- gaps, such as what happens after a restart
- things that contradict another design or the project
- choices of the writer that you did not ask for

### Who approves designs

One setting in **Lead setup**. A press changes it at once.

| Position | What it means |
| --- | --- |
| Always you | Every design waits for you |
| Auto | The lead approves, and leaves you what is doubtful |
| Always the lead | The lead decides about every design |

- Board managers have no setting of their own. They ask nothing when all is clear.
- A new profile starts with Auto. It counts for the lead's own designs too.
- A change counts at once, also for designs that already wait.
- The page Designs names who approved each one.
- You can still object later. The lead then makes a task.

### What Auto leaves to you

- A choice you did not make that changes what you see or can do.
- Something that cannot be undone, or may lose data.
- Something about security or money.
- A new cost, such as a paid service.
- A point where the writer and the reviewer do not agree.

The lead decides the rest itself and lists its choices in the design.

### A design that is left to you

It stands in **Needs you** on Home. With Auto you get only the questions about doubtful points, above the design. With Always you, you also approve the design.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The lead approves its own design and misses a mistake | Another agent has always checked it. You see every approved design and who approved it |
| Auto asks too often or too rarely | You tell the lead, and it remembers this for the project |
