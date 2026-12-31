# Parts of a ticket

Status: approved

## Goal

You can split any ticket into smaller ones, and its parts show how far the whole work is.

## Why

Work often turns out bigger than planned, also a bug. Only one agent can work on a ticket, so a large one takes long and is hard to check.

**Decision:** approved

## Words

- **Ticket:** a task, a bug or a story on a board.
- **Part:** a ticket inside another ticket.
- **Run:** the work of agents on one ticket.
- **Manager:** the agent that leads a board and starts runs for its tickets.

## Design

### Parts in a ticket

![A bug with two parts](ticket-parts/parts.png)

*Added: 1. the list **Parts**, 2. the field for a new part.*

You split a ticket here. **Add** puts a new part into the list.

- A title makes a new ticket, which is a task at first.
- A key, such as GC-12, moves that ticket here, also out of another ticket.
- The cross takes a part out. It stays on the board by itself.
- The manager of the board can split tickets too.

**Decision:** approved

### Rules for parts

- A task, a bug or a story can be part of any other ticket.
- A part can have parts of its own.
- A ticket is part of one other ticket at most.
- A ticket cannot be part of itself or of its own parts.
- A ticket and its parts are always on the same board, and move together.

**Decision:** approved

### Parts on the board

![A part and the ticket it belongs to on the board](ticket-parts/board.png)

*Added: 1. the name of the ticket that a part belongs to, 2. how many parts are done.*

You see what a small ticket belongs to without opening it. A press on the title of a card opens the ticket.

- A task or a bug is always a card, also when it has parts.
- The card stands in the row of the nearest story above it.
- A story is always a row, also when it is a part.

**Decision:** approved

### Status of a ticket with parts

The status follows the parts:

| Its parts | Status of the ticket |
| --- | --- |
| None was started or closed, and all wait for other tickets | Waiting |
| None was started or closed, and at least one can start | Ready |
| At least one was started or closed, and not all are closed | Doing |
| All are closed | Review |

A part is closed when it is done or no longer needed.

The ticket never closes by itself, because a part may be missing. You or the manager close it from Review.

Without parts left, an open ticket is Waiting or Ready again.

**Decision:** approved

### New parts in a closed ticket

You can add what is missing also after a ticket was closed.

- An open part opens the closed ticket again, and every closed ticket above it.
- The same happens when you open a closed part again.
- A closed part changes nothing.

**Decision:** approved

### Splitting a ticket that has an agent

![The choice when a ticket with an agent gets its first part](ticket-parts/split.png)

*Added: 1. **Give the agent to GC-33**, 2. **Cancel its run**.*

Agents work only on tickets without parts. So when you add the first part, you choose what happens to the run:

- **Give the agent to GC-33** moves the run there, only for that part.
- **Cancel its run** stops the agent, and then adds the part.

Until you choose, nothing changes and the agent works on.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| All parts are done, but nobody closes the ticket | It stands in Review, where you and the manager look for finished work |
| The agent goes on with the whole work, although its ticket is now only a part | The agent is told which part is left for it |

**Decision:** approved

## Limitations

- The system does not suggest how to split a ticket.
- Parts have no order. One part waits for another only if you say so.
- An agent cannot work on a ticket with parts, only on the parts.

**Decision:** approved
