# Home and the project lead

Status: approved. Being built in the prototype, not yet in the product (`home-page`, `project-lead` and `small-tasks` in the [roadmap](../roadmap.md)).

## Goal

You say everything to one manager, the project lead, and it decides who does what. The new page Home shows what waits for you, what works and what is done.

## Why

You say many things at once and do not sort them. The Inbox wants you to sort each thought yourself, so it does not help you.

**Decision:** approved

## Words

- **Board:** the tasks of one goal, led by its own manager.
- **Project lead:** the manager that you talk with about a whole project.

## Design

### Home

![Home with the chat of the project lead open](home/home.png)

*Added: the page **Home**.*

Nightdokk opens with Home. It shows one project, the one whose lead you talk with, and collects from all its boards:

| List | What is in it |
| --- | --- |
| Needs you | Questions, designs to approve, finished work to review |
| Working | What agents and managers do now |
| Done | What was finished since you last looked |

**Got it** takes finished work off Home. It stays on its board.

**Decision:** approved

### The chat on Home

![The chat on Home in four sizes](home/sizes.png)

*Added on every page: the button for the full screen, next to the close button.*

It is the same chat window as on other pages. Only two things are special on Home:

- **Open from the start:** it takes half of the page each time you come.
- **The lists make room:** they get narrower. On other pages the chat covers the page.

You drag the left edge, the top or the corner, as today. When the lists have no more room, the chat covers them.

You can close the chat and open it again with the button at the bottom. On a phone and an upright tablet it starts closed and opens over the page.

**Decision:** approved

### The project lead

Each project has one, with one conversation that never ends. You write anything, and it decides:

| What you say | What it does |
| --- | --- |
| Something small | Makes a task and starts it |
| Something large | Makes a board with its own manager |
| An idea | Saves it, and reminds you when it fits |
| A question | Looks at the boards and answers |

It never does long work itself. It gives a plan to another agent, so you can always write on.

**Decision:** approved

### Which manager the button opens

![Home and the chat on a phone](home/phone.png)

*On a phone the chat opens over the page.*

The button at the bottom works as today: it opens the manager that fits the page.

| Page | Manager it opens | Managers in the list |
| --- | --- | --- |
| Home | The lead of the chosen project, or the first lead if all projects are chosen | The leads of all projects |
| A board, or a design of it | The manager of that board | All managers and all leads |

When you choose another lead on Home, the lists change to that project.

The list shows **Nightdokk lead** in bold, and **Project lead** in grey under it.

**Decision:** approved

### Small tasks

![The board Small tasks](home/small-tasks.png)

*Added: the board **Small tasks**, the first one on the page Boards.*

It holds the tasks that need no manager of their own. It is an ordinary board without a plan, and a task can still wait for another one. **Done** shows the last 7 days, and **Show older** the rest.

**Decision:** approved

### Inbox

The page Inbox and the field **Capture to inbox** go away. What you saved there is kept.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The project lead understands you wrongly and starts the wrong thing | It answers at once what it made of your words. You can correct it there |
| The conversation becomes too long for the AI | The tasks, ideas and decisions are saved apart from it, so it can go on from them |

**Decision:** approved

## Limitations

- Boards and managers are not built yet, so all this starts in the prototype.
- You can talk with the project lead in one conversation at a time.

**Decision:** approved
