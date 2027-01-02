# Project history with rollback of one change

Status: approved on 2027-01-01. The page, the rollback button and the chat of the lead are built in the prototype, not in the product (`project-history` and `change-rollback` in the [roadmap](../roadmap.md)). [When the lead does it](#when-the-lead-does-it) is built in the prototype too (`lead-rollback`). Since [Setup of a project](project-setup.md), the setting is **Who decides**.

## Goal

You see what happened in a project, and take one bad change out of Nightdokk without an agent.

## Why

A rollback of an update takes away all its changes. Usually only one of them is bad, and you want to keep the others.

## Words

- **Change:** one merged pull request.
- **Rollback of a change:** a new pull request that removes what the change brought.

## Design

### The page

![The page Project history with Rollback beside the changes](project-history/history.png)

*Changed: **History** leaves Statistics and becomes a page in the menu, after Project docs. Added: **Rollback**.*

The chat on this page opens with the project lead, so that you can ask about any change.

### A rollback in the history

A rollback is a row of its own, at its own time, so the newest one is on top. A red arrow back stands in place of the dot. The row says who did it and why.

The change it took out stays where it was and says when it was rolled back. It has no button any more. A rollback has one, and brings the change back.

### Which changes have the button

- Only changes of Nightdokk itself. Other projects show their history without buttons.
- Only changes of the last update, and newer ones that are not installed yet.

Nightdokk tries each rollback on a copy first. If it is not possible, the button is off and the reason stands below the title:

- later changes build on it
- it changed the database

Then you tell the lead, and agents repair it.

### What the button does

```mermaid
flowchart TD
  A[You press Rollback, and may write why] --> B[Nightdokk makes the pull request itself]
  B --> C[The automatic tests]
  C -->|Passed| D[Merged, and shown in the history]
  C -->|Failed| E[Nothing is merged, and you see why]
```

*No agent works or reviews here.*

The change is gone from your Nightdokk after the next update. Until then the page says that the update is waiting.

### When the lead does it

This comes after the button, as a pull request of its own, because it gives the lead a new right. **Who decides** in [Project setup](project-setup.md) counts here too:

| Position | What it means |
| --- | --- |
| Always you | The lead only suggests it |
| Auto | The lead does it when you told it what is broken and the cause is proven. Otherwise it asks you |
| Always the agents | The lead decides |

It starts with Auto. The history names who did each rollback.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A rollback breaks something else | The automatic tests run before the merge. A rollback can be rolled back too |

## Limitations

- Other projects get rollback later, each with a rule of its own.
- The tab **Rollbacks** with statistics is [a design of its own](rollback-statistics.md).
