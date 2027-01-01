# The tab Rollbacks in Project history

Status: approved on 2027-01-01. Built in the prototype, not in the product (`rollback-statistics` in the [roadmap](../roadmap.md)).

## Goal

You see how often a merged change turns out to be bad, and which agent setup makes such changes.

## Why

Green checks do not show that a change was good. A [rollback](project-history.md) does, and today nobody counts them.

## Design

### The tab

![The tab Rollbacks in Project history](rollback-statistics/rollbacks.png)

*Added: the tabs **History** and **Rollbacks** on the page Project history.*

| Block | What it tells you |
| --- | --- |
| How many changes are rolled back? | The share now and in the period before |
| Whose changes are rolled back? | Which profile makes bad changes more often, over the last 30 days |
| Latest rollbacks | What was wrong, and who rolled it back |

A press on a rollback opens it in **History**.

### How it counts

- A change counts in the week it was merged, not when it was rolled back.
- If you bring a change back, it counts as good again.
- A rollback of a whole update does not count, because the bad change is unknown.
- Nightdokk is the only project with numbers, because only it has rollbacks.

Below 5 changes the page shows numbers without percentages, because one rollback would change them too much.

### The reason

**Rollback** asks "What was wrong?" before it starts. You may leave it empty. The lead always writes a reason.

The lead reads these reasons when it plans the repair.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A profile looks bad because it gets harder tasks | The page shows the number of changes beside the share |
| Small mistakes are repaired, not rolled back | The tab says that it counts rollbacks only |
