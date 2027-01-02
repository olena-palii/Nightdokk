# When managers wake up

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`wake-by-run`, `wake-by-ticket`, `wake-by-manager`, `wake-by-board`, `wake-by-time` and `wake-after-limit` in the [roadmap](../roadmap.md)).

## Goal

The lead and the managers sleep while nothing needs them. They wake up by themselves when something important happens, or at a time they chose.

## Why

Today a manager works only after you write to it. So a finished run or a question waits until you notice it, also at night.

## Words

- **Board manager:** the manager that leads the tasks of one board. The pictures still call it Feature lead.
- **Project lead:** the manager that you talk with about a whole project.
- **To follow:** to be woken when something important happens there.

## Design

### What a manager can follow

| It follows | It wakes up when |
| --- | --- |
| A run | The run asks, waits for approval, fails, stops at a limit, is merged or is cancelled |
| A story, a task or a bug | It is done, closed as **Won't do** or opened again |
| A manager | The manager asks something or needs an approval |
| A board | All its tasks are done, none can go on, or a task became free through another board |

There is one choice for each: to follow or not.

Ordinary steps, such as a passed check, wake nobody. Neither does what the manager did itself.

### What it follows from the start

- **A board manager** follows its board and all runs of it.
- **The lead** follows the managers of its project, and runs without a board manager.

So a question of a run goes to its manager first. The lead wakes up only when the manager does not know the answer.

Both can follow more, for example a task of another board that they wait for. They can stop only what they added themselves.

### What it is told

![The chat of a manager with a message that woke it](wake-up/woken.png)

_Added: the grey message of the system._

The message says what happened, with a link, and when the manager woke up. You see it in the chat, so you always know why the manager started to work.

- If it works already, it gets the message after its turn.
- What happens in the meantime comes together, as one message.
- What is settled by then is left out.

### At a time

A manager can also choose a time:

- once, such as in 2 hours, to look at something again
- again and again, such as every morning at 9:00

It decides itself how often.

It writes down what it wants to do then, and gets these words when it wakes up. If the computer was off or asleep, it wakes up once, as soon as the computer is on.

### After a pause or a usage limit

A manager does not wake up while you have paused it, or while its AI has no limit left.

Everything that happens meanwhile is kept, also the times that have passed. When you go on, or after the reset, it wakes up by itself and gets all of it as one message.

### What wakes this manager

![The list of what wakes a manager](wake-up/list.png)

_Added: **Wakes up for**._

The list stands in the details of a manager. It shows its own board, which also stands for all runs of it. Below are runs and tasks of other boards, managers and times.

You can take out what was added later, but not what it follows from the start. The manager is told about it.

## Risks

| What may happen | What we do about it |
| --- | --- |
| Managers wake up often and use up your limit | Events come together as one message. Statistics shows their tokens, and you can take out a time |
| A manager sleeps because it follows nothing | Nobody can take out what it follows from the start |
| A message is lost in a restart | It is saved before it is passed on, and waits until the manager has read it |

## Limitations

- You are not told in this way. What needs you stands on Home.
- Things outside, such as a new issue on GitHub, wake nobody.
