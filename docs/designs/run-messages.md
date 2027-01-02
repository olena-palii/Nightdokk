# Messages to the agent of a run

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`run-message` in the [roadmap](../roadmap.md)).

## Goal

You, the manager and the lead can write to the agent of a run while it works. The chat of the run shows who wrote each message.

## Why

A manager that learns something new, from you or from another run, has to wait until the run is finished. Then the agent has worked for nothing.

## Words

- **Run agent:** the agent that does the whole work of a run.
- **Board manager:** the manager that leads the tasks of one board.
- **Project lead:** the manager that you talk with about a whole project.

## Design

### Who can write

| Who | To which runs |
| --- | --- |
| You | All |
| The project lead | All runs of its project |
| A board manager | The runs of its board |

The run agent answers in the same chat. Everybody in the table sees all messages there.

### Who wrote it

![The chat of a run with messages of a manager and the lead](run-messages/chat.png)

_Added: the picture, the name and the role at each message._

Each message shows who wrote it: you, a manager, the lead or the run agent. A press on the name of a manager or a lead opens its chat. An old message keeps the name of the one who wrote it, also when the board has another manager now.

### When the agent reads it

| The run | The agent reads it |
| --- | --- |
| Waits in the queue | With the task |
| Works | After its turn |
| Asks something | At once, as the answer |
| Is checked or reviewed | Afterwards, with the findings |
| Waits for approval | At once. If it has to change something, a new round starts |
| Is paused, failed or at a limit | When the run goes on |
| Is merged or cancelled | Not at all, the chat is closed |

If no rounds are left, only your message adds one.

Until the agent has read a message, it shows **Waiting**, and the sender can change it or take it back.

### When only you may approve

The manager still looks at the finished run first and can send it back with a message. So you do not read work that is not ready.

Until the manager has looked, Home shows **Manager is checking**. You can still approve at once.

Such a run stands last in **Needs you**, and the number there does not count it. When the manager has looked, it moves to its normal place and counts.

### Interrupt

![The choice to interrupt the agent](run-messages/interrupt.png)

_Changed: **Interrupt** is there already. Now the manager and the lead can do the same as this button._

A turn can last an hour. With **Interrupt** the agent stops at once, reads the message and goes on from there. What it has changed so far is kept.

### When two messages contradict

- Your words count more than those of a manager or the lead.
- The words of the lead count more than those of a manager.
- The agent says in the chat which message it did not follow, and why.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A manager and the agent write to each other without end | The turns count in the limits of the run, so the run stops and asks |
| A manager interrupts too often, and the work hardly moves on | The chat shows each interruption and who made it. You can tell the manager |

## Limitations

- Nobody writes to the review agents, so that they judge on their own.
- The messages are for the agent. Managers do not talk with each other there.
