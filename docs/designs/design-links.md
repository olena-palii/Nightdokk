# Links between designs, boards, tickets and managers

Waits for your approval. Nothing of it is built yet. The prototype gets it first.

## Goal

When you open a ticket, you see which design it carries out. When you open a design, you see where the work on it goes on and who leads that work, and nobody has to keep that up to date by hand.

## Why

Today a design in the prototype has one place, which you choose on its own page. This has consequences you can see:

- A design about two stories, or about work on two boards, can name only one of them.
- To say what a ticket is about, you have to leave the ticket and open the design.
- A design has a manager of its own. The tickets under it are then in the plan of that manager, also when another manager leads the board.

## Design

### Link and mention

- A **link** says that a board or a ticket carries out a design.
- A **mention** says that a text only touches a design. It is the ID of the design in a description or a comment, and it opens the design with a click.
- You can mention a design in any status, also an implemented or a cancelled one.
- A mention never becomes a link by itself. It changes no status and no plan.
- The overview of a design ends with the section **Mentioned in**. It lists the designs and the tickets that mention the design, with their names and statuses, and stands apart from the links. A ticket that already has the design in its Design section is left out. Without mentions there is no section.

### Where you link a design

- You add and remove a link on a board, in its menu with the three dots, or on any ticket. The page of the design has no control for it.
- A manager can add and remove links on the boards it leads and on their tickets.
- One design can have links on many boards and tickets, and one board or ticket can have links to several designs.
- A design and everything linked to it are in the same project.

### What a ticket shows

- The overview of a ticket has the section **Design**, right after the description. It lists the ticket's own designs first, then those of its parents from the nearest one up, then those of its board.
- An inherited design names the parent or the board it comes from. You can remove it only there.
- A design that comes from several places is listed once, at the nearest one.
- A ticket that moves keeps its own links. The inherited ones follow its new parent and board.
- A card and the lane of a story show only their own links, and leave out a design that a parent or the board is linked to as well. The designs of the whole board stand once, in the summary above it.

### What a design shows

The page of a design shows its links and does not change them.

- It leaves out a ticket when its board or one of its parents is linked to the design too. The link of the ticket is kept, so the ticket is shown again when the link above it is removed. A linked ticket on another board stays visible.
- Boards come first, then stories, tasks and bugs.
- Up to 3 links show the key and the name. If there are more, all of them show only the key, separated by commas, and the name is in the tooltip.
- A ticket is followed by a link to its board.
- Without a link the page says "No board or ticket yet".
- The plan of the design lists every ticket that has the design, its own or inherited. A ticket with two designs is in the plans of both.

### Managers

- A board has one manager at most at a time. The manager of a ticket is the manager of its board. A design changes nothing about that.
- The plan of a manager lists the tickets of the boards it leads.
- The board and the manager both show who led it before and when, also after another manager takes the board.
- The plan of a manager who stopped leading a board, or is archived, keeps only what was closed before that moment, and later changes do not touch it. When the manager gets the board back, the plan also shows the work from then on. Everything closed in between belongs to the manager who led the board then.
- Nobody chooses a manager for a design. The design shows the managers of the boards where it has a link, on the board itself or on one of its tickets.
- A manager leads a design for as long as it leads such a board and the link is there. The design and the manager both show the earlier times, with their dates.
- You can discuss a design before it has a link or a manager. The discussion belongs to the design, so it goes on when the managers change.

### Status of the design

| Status | How the design gets there |
|---|---|
| Idea | You write it down |
| Design | The discussion has an answer to every question |
| In progress | By itself, when the first of its tickets starts after your approval. You can also start the work yourself |
| Implemented | Only you decide it |
| Cancelled | Only you decide it, and you give the reason |

- A ticket of a design is a ticket that shows it in its Design section. It starts when it moves to Doing.
- A ticket that started before the approval changes nothing, because it may be the one that writes the design. The same holds while a change of the text waits for your approval.
- A design stays in progress during a pause and also when all its tickets are closed. Its page then says that all the work is closed and offers to close the design.
- No status needs a link. You can start or close a design that has none, for example one that was built before it was written down here.
- The other conditions stay: the work starts only on an approved text, and a design is implemented only when every criterion has an accepted proof.
- Implementing or cancelling a design changes no ticket and no board. Before you cancel, you see how many of its tickets are still open.
- Archiving a board changes no ticket and no design. The design shows the board as archived. When the board comes back, everything has the status it had.

### Closed designs

- You cannot choose an implemented or a cancelled design for a new link. If a design is closed while you choose, the link is refused.
- The links it already has stay, so you can see which work carried it out, also when only a part was done. The ticket shows the status of the design next to its name.
- You can remove such a link on the board or the ticket, for example to link a new design there.
- A design that you open again can get new links.
- The history of a design has an entry for every link that was added or removed: when, where, and by whom.

### When an implemented design has to change

- **The idea itself changes.** Write a new design that mentions the old one, and link the work to the new one. The old design shows the new one under "Mentioned in".
- **The code does not do what the design says.** This is a bug. Mention the design in its description. No new design is needed.
- **The design was closed by mistake.** Open it again. It is in progress then, with its links.

### Rules for actions

- A link and its entry in the history are saved together or not at all.
- An action that is not allowed changes nothing and says why.

## Guarantees

Each one is a single statement about the saved data or about what a page shows. It is true at any moment, and a check needs no knowledge of what happened before.

Links:

1. A design and every board and ticket linked to it are in the same project.
2. A board or a ticket has at most one link to the same design.

Pages:

3. The Design section of a ticket lists exactly the designs linked to the ticket, to a ticket above it, or to its board, each of them once.
4. Every link of a design is on its page, or its board or a ticket above it is.
5. No ticket on the page of a design has its board or a ticket above it there too as a link of its own.
6. The list of designs to link to a board or a ticket has exactly the designs of its project that are not closed and have no link there yet.
7. **Mentioned in** on the page of a design lists exactly the other designs whose current text has its ID, and the tickets whose description or comments have it and whose Design section does not have the design.

Managers and plans:

8. A board has at most one manager.
9. The current managers of a design are exactly the managers of the boards where the design has a link.
10. An open ticket without parts is in the plan of a manager exactly when that manager leads its board.
11. A ticket without parts is in the plan of a design exactly when the design is in its Design section.

## Out of scope

- The lines of a design that a ticket was made from. They still show which points have no ticket, and they add no link.

## Accepted limits

- A mention is found by the ID of the design. A text that only describes the design is not found.
- A closed design cannot get a link that someone forgot. Open it again to add one.

## Acceptance criteria

- All guarantees hold after any sequence of actions
- A design linked to a story is shown in the details of every task of the story
- A task linked to a design shows it above the design of its story and of its board
- A design linked to a story and then to its board shows only the board, and shows the story again when the link of the board is removed
- A design linked to a board and to a story of another board shows both
- A design with 4 links shows 4 keys without names
- An approved design gets In progress when its first ticket moves to Doing, and stays so when that ticket is closed
- A ticket that was in Doing before the approval does not put the design in progress
- A design without links can be started and implemented
- An implemented or cancelled design cannot be chosen for a link, and its old links stay
- Archiving a board and bringing it back changes no status
- An ID of a design in the description of a ticket opens the design, also when the design is implemented, and the design lists the ticket under "Mentioned in"
- When another manager takes the board, the design shows the new manager, and the old one with dates
- The plan of a manager with two boards shows the Ready tickets of both
- The Design section and the page of a design pass the layout tests on every screen size
