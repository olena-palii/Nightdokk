# Tickets without type limits, status history, and a plan from dependencies

Approved on 2026-12-30. Nothing of it is built yet. The prototype gets it first.

## Goal

You can split any ticket, change its type at any time, and see why it has its status. A manager sees which work can start now without anyone writing waves by hand.

## Design

### One kind of ticket

- Task, bug and story are types of one ticket. Changing the type loses nothing: status, priority, agent, links and history stay.
- Any ticket can be part of any other ticket. A bug can be split into bugs or tasks.
- A ticket has at most one parent. The parent and its parts are on one board, and moving the parent moves its parts.
- Only a story is a lane on the board. A part of a task is a card in the lane of the nearest story above it, and names its parent.
- A ticket can depend on tickets of other boards of the same project.

### Status

The columns stay Backlog, Ready, Doing, Review and Done.

- **Backlog and Ready** are computed. A ticket that nobody started is in Backlog while something blocks it, and in Ready when nothing does. A blocked ticket that nobody started cannot be started or moved to Doing, Review or Done, except to close it as "Won't do". To start it earlier, remove the dependency.
- **A blocker** is a ticket that this one waits for and that is not Done, or was closed as "Won't do". A Done ticket blocks nobody, also when something it waited for was opened again.
- **Parts wait for the blockers of their parent**, at every level.
- **A ticket with an agent** follows its run. It is Doing from the start of the run, also while the coordinator plans, so that nobody starts it twice. It is Done only when the run succeeded and its pull request is merged. A failed or cancelled run puts it back in Ready, or in Backlog if something blocks it.
- **A ticket with parts** has no status of its own. It is Doing once a part was started or closed, and Review when all parts are closed. Then you or the manager close it, because parts may still be missing. Before that it is Ready if any part is Ready, and Backlog otherwise.
- **Adding a part to a closed ticket** keeps it closed if the part is closed. If not, every closed ticket above the part opens again. The same happens when a closed part is opened again. A part that is no longer needed can be taken out or closed as "Won't do".
- **Taking the last part out** gives the ticket a status of its own again. A closed ticket stays closed, and any other is in Backlog or Ready.
- **A blocker added to a ticket in Doing or Review** does not stop the work, which can still be finished. The card shows it as blocked.

### Agents

- One ticket has at most one agent, and only a ticket without parts and without blockers can start one.
- When you split a ticket that an agent works on, Nightdokk offers to move the run to the first part, or to cancel it first.

### Status reason

A short label next to the status says why the ticket is there. Nobody fills it in, and no column is added. It is the reason of the latest entry in the history, with two exceptions:

- "Waits for" always names the blockers of this moment.
- "Run failed" and "Cancelled by you" stay until a new run starts, you allow one, or the ticket is closed. If the ticket gets blocked in between, it shows "Waits for" as well.

The card shows the label only when it changes what you do next:

| Column | Label | What follows |
|---|---|---|
| Backlog | Waits for ND-7 | Nothing to do until ND-7 is done |
| Ready | Run failed | The run stays linked, so it can go on with the same branch. The manager tries again or asks you |
| Ready | Cancelled by you | The manager does not start it again until you allow it |
| Review | All parts done | Close it, or add the missing part |
| Done | Won't do | It no longer holds its parent open. Tickets that wait for it stay blocked until someone removes the dependency |

The details of a ticket show the reason of every status, with its time.

### History

- Tickets and designs keep every change of status: when, from what to what, who or what changed it, and the reason.
- An entry is saved together with the change. When one finished ticket unblocks three others, each of the three gets an entry.
- **History** is a tab of its own in the details, in Full view, and on the page of a design.

### Plan instead of waves

The Plan tab of a manager and of a design replaces the numbered waves:

| Part | What it lists |
|---|---|
| In progress | Doing and Review, with the agent and the start time |
| Can start | Everything in Ready. A manager starts these up to its limit of runs, except the ones "Cancelled by you" |
| Next, step 1, 2, 3 | Blocked tickets in the order they get free. Each row names what it waits for |
| Done | Finished tickets with their times, always shown, the latest first |

In each part the higher priority comes first. With the same priority, the ticket that unblocks more open tickets comes first, also counting those that wait through others.

Each row is a ticket without parts, and names its parent. A ticket with parts gets a row under **In progress** only when all its parts are closed and it waits to be closed itself, and under **Done** after that. A ticket that waits for one closed as "Won't do" cannot get free by itself, so it stands after the steps, above Done, and asks for a decision.

The plan is computed from statuses, dependencies and the history each time and is never saved. A ticket that gets free moves to **Can start** at once. The timeline uses the same calculation: it draws the arrows for people, and the plan is the list for the manager. A blocker from another board is a pale card in the timeline, with an arrow and the name of its board.

### Designs, boards and managers

- A design belongs to one place: a whole board or one ticket, usually a story. A board can hold several designs, one for each story.
- You choose the place before the work on the design starts. A cancelled design gives its place up, so another design can take it.
- A ticket belongs to the nearest design above it: first its parents, then its board.
- A manager can lead several designs and works on their boards. A ticket belongs to the manager of its design, or to the manager of its board if it has no design.
- A board has one manager at most at a time. The board and the manager both show who led it before and when, also after another manager takes the board.
- The plan of a manager who stopped leading a board, or is archived, keeps only what was closed before that moment, and later changes do not touch it. When the manager gets the board back, the plan also shows the work from then on. Everything closed in between belongs to the manager who led the board then.
- The same rules hold for a design and its manager. You choose the manager of an open design among the active managers of its project. The designs of an archived manager have no manager until you choose another one or restore this one.

### Rules for actions

- Changing the type of a ticket changes nothing else.
- An agent starts only on a ticket that is in Ready and has no parts.
- A manager does not start a ticket with the status reason "Cancelled by you".
- A manager does not start a run when it already has as many active runs as its limit. If you lower the limit, the runs that are already active go on.
- An entry in the history is never changed or deleted.
- A change, its entry, and everything it unblocks are saved together or not at all.
- An action that is not allowed changes nothing and says why.

## Guarantees

Each one is a single statement about the saved data or the plan. It is true at any moment, and a check needs no knowledge of what happened before.

Links:

1. A ticket is on exactly one board.
2. A ticket has at most one parent.
3. A ticket and its parent are on the same board.
4. No ticket is part of itself, directly or through other tickets.
5. No ticket waits for itself through any mix of dependencies and parents. For example, if ND-2 is part of ND-1 and ND-3 waits for ND-1, then ND-2 does not wait for ND-3.
6. Two tickets linked by a dependency are in the same project.

Statuses:

7. A ticket without parts that is in Ready has no blocker. Blockers on other boards, on archived boards, and of any ticket above it count too.
8. A ticket without parts that is in Backlog has a blocker.
9. An open ticket with parts has the status that follows from its parts.
10. A Done ticket has no open part at any level.

Status reasons:

11. The status reason of a Done ticket is "Merged", "Closed by you", "Closed by the manager" or "Won't do". So it is never "Run failed" or "Cancelled by you".
12. A ticket with the status reason "Merged" has a merged pull request.
13. A ticket with the status reason "Run failed" or "Cancelled by you" is in Backlog or Ready.
14. "Waits for" on a ticket names exactly its current blockers.

Agents:

15. A ticket has at most one active run.
16. A run belongs to at most one ticket.
17. A ticket with an active run is in Doing or Review.
18. A ticket with parts has no active run.

Designs and managers:

19. A design that is in progress or implemented belongs to exactly one board or one ticket.
20. A board or a ticket has at most one design of its own.
21. A ticket has at most one manager.

History:

22. The last entry of a ticket ends in its current status.
23. Each entry starts from the status where the one before it ended.
24. Every entry has a time, an author and a reason.

Plan:

25. Every ticket without parts is in exactly one part of the plan.
26. **Done** lists only tickets in Done.
27. **In progress** lists only tickets in Doing or Review.
28. **Can start** lists only tickets in Ready.
29. **Next** lists only tickets in Backlog.
30. A ticket in a step of **Next** stands in a later step than every ticket there that it waits for.

Progress:

31. If a project has an open ticket, at least one of its tickets is in Ready, Doing or Review, or waits for a ticket closed as "Won't do".

## Out of scope

- A "Same code" link between tickets that change the same files. It would neither block nor set an order, so it would only repeat what a merge conflict shows later, and Checks already wait until a conflict is resolved. When the order matters, use a dependency.
- New columns.

## Accepted limits

- Two tickets without a dependency can change the same code and end in a merge conflict.
- The history starts when it is built. Older changes of status are not known.

## Acceptance criteria

- All guarantees hold after any sequence of actions
- Changing a story to a task and back loses nothing
- A bug can be split into two bugs
- A link that would make a circle is refused, and the message names the tickets in it
- A ticket moves to Ready when its last blocker is done, also when the blocker is on another board
- A cancelled run puts a ticket without blockers in Ready with the label "Cancelled by you"
- A manager does not start a ticket "Cancelled by you" until you allow it
- A blocked ticket that nobody started cannot be dragged out of Backlog
- Opening a part again opens every closed ticket above it
- A ticket belongs to the design of its story, or to the design of its board if the story has none
- The plan of a manager with two boards shows the Ready tickets of both
- The timeline shows a blocker from another board with the name of that board
- Every entry in the history shows its time, both statuses, author and reason
- The History and Plan tabs pass the layout tests on every screen size
