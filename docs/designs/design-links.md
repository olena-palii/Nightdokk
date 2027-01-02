# One design for a story, one manager for a board

Approved on 2026-12-31. [The page of a design](./design-page.md) changed it on 2027-01-02. The prototype has it, the product does not yet.

## Goal

When you open a task, you see which design it carries out. When you open a design, you see its story, its board and who leads the work.

## Design

### Story and design

- A story has at most one design, and a design has exactly one story.
- **New idea** makes a design and its story. **Write a design** on a story without a design does the same for that story.
- The design is the tab **Design** of its story. A press on a design, in the list or in a text, opens the story at this tab.
- Every task and bug under the story shows the design in the section **Design** after the description. A task or a bug has no design of its own.
- When a story without a design is part of another story, it shows the design of that one. So every ticket shows the nearest design: its own, or the one of the nearest story above it that has one.
- A story with a design stays a story.

### The tab Design

- Its Plan tab lists the tickets that show this design. A story without parts is there itself.
- On Home a design names its story, its board and its manager, and each opens with a click.

### Board and manager

- A manager leads one board, and a board has one manager. They stay together: neither gets another one later.
- A board can also be without a manager, and then you lead it yourself. You can give it a manager at any time with **Add a manager** in the menu of the board.
- A manager and its board are archived together and come back together. New work gets a new board with a new manager.
- If tasks are still open, you see how many before you archive. They come back with the board and keep their status, but Waiting and Ready follow their blockers as always.
- The Plan tab of a manager lists the tickets of its board.
- The manager of a design is the manager of the board of its story. Nobody chooses it on the design.
- You can discuss a design when its board has no manager.

### State of the design

A design has no status of its own. The status is that of its story. The tab shows one state of the text:

| State | When |
|---|---|
| Waits for you | It has an open question, or the text or a change waits for your approval |
| Approved | The text is approved |
| Draft | Neither of these |

- You finish or close the story, not the design.
- The design of a story that is done does not change and asks nothing.
- When the idea of a finished design changes, write a new story with its own design.

## Guarantees

1. A story has at most one design.
2. A design has exactly one story.
3. A board has at most one manager.
4. A manager leads at most one board.
5. The design of a done story does not change.
6. A manager and its board are both active or both archived.

## Out of scope

- A design for a whole board or for a single task.
- Mentions of a design in a text. They get a design of their own.
- A setting for designs that must wait for your approval.

## Acceptance criteria

- I can write a design on a story that has none
- When I open any task of the story, I see its design and can open it
- When I open a design, I see it as a tab of its story
- The Plan tab of a design shows me the tasks of its story
- I finish or close the story, and its design then stays as it is
- When I archive a manager, its board goes to the archive too, and the other way round
- When I bring a board back, its manager is back too, and every task has the status it had, unless its blockers changed meanwhile
- I can read and use all of this on a phone, a tablet and a computer
