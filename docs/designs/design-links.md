# One design for a story, one manager for a board

Approved on 2026-12-31. Nothing of it is built yet. The prototype gets it first.

## Goal

When you open a task, you see which design it carries out. When you open a design, you see its story, its board and who leads the work.

## Design

### Story and design

- A story has at most one design, and a design has at most one story.
- You or the manager choose the design on the story, in the section **Design** after the description. You can remove it there too.
- Only a design that is not closed and has no story yet can be chosen.
- Every task and bug under the story shows its design in the same section. A task or a bug has no design of its own to choose.
- When a story without a design is part of another story, it shows the design of that one. So every ticket shows the nearest design: its own, or the one of the nearest story above it that has one.
- A story with a design stays a story. To change its type, remove the design first.

### Page of the design

- It names the story, the board and the manager, and each opens with a click. None of them can be changed there.
- Its Plan tab lists the tickets that show this design. A story without parts is there itself.
- Before the design has a story, the page says "No story yet".

### Board and manager

- A manager leads one board, and a board has one manager. They stay together: neither gets another one later.
- A board can also be without a manager, and then you lead it yourself. You can give it a manager at any time with **Add a manager** in the menu of the board.
- A manager and its board are archived together and come back together. New work gets a new board with a new manager.
- If tasks are still open, you see how many before you archive. They come back with the board and keep their status, but Waiting and Ready follow their blockers as always.
- The Plan tab of a manager lists the tickets of its board.
- The manager of a design is the manager of the board of its story. Nobody chooses it on the design.
- You can discuss a design before it has a story or a manager.

### Status of the design

| Status | How the design gets there |
|---|---|
| Idea | You write it down |
| Design | The discussion has an answer to every question |
| In progress | By itself, when the first task of its story starts |
| Implemented | You or the manager decide it |
| Cancelled | You or the manager decide it, and give the reason |

- Your approval of the text blocks none of this. The page shows whether you approved it.
- You can also set In progress and Implemented for a design without a story, such as one that was built before it was written down here.
- Closing a design does not remove it from its story, and changes no task. You can still remove it there, such as to choose a new design.
- When the idea of a finished design changes, write a new design with a story of its own.

## Guarantees

1. A story has at most one design.
2. A design has at most one story.
3. A board has at most one manager.
4. A manager leads at most one board.
5. A closed design gets no new story.
6. A manager and its board are both active or both archived.

## Out of scope

- A design for a whole board or for a single task.
- Mentions of a design in a text. They get a design of their own.
- A setting for designs that must wait for your approval.

## Acceptance criteria

- I can choose a design on a story, and remove it there
- I am offered only designs that are not closed and have no story yet
- When I open any task of the story, I see its design and can open it
- When I open a design, I see its story, its board and its manager, and can open each of them
- The Plan tab of a design shows me the tasks of its story
- I see a design in progress as soon as the first task of its story starts
- When all tasks of the story are closed, the design still waits for me or the manager to close it
- When I archive a manager, its board goes to the archive too, and the other way round
- When I bring a board back, its manager is back too, and every task has the status it had, unless its blockers changed meanwhile
- I can read and use all of this on a phone, a tablet and a computer
