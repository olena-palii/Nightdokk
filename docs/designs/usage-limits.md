# Using up the limit of Claude and Codex

Status: approved by the owner on 1 January 2027. Built.

## Goal

Agents use the 5-hour and the weekly limit up to the end. Nothing stops or waits while some of the limit is left.

## Why

A rule such as "stop at 10%" would leave a part of the limit unused. Claude and Codex also refuse work for a moment when too much starts at once, although the limit is not used up.

**Decision:** approved

## Words

- **Limit:** how much you may use Claude or Codex in 5 hours and in a week.
- **Reset:** the moment when a limit is full again.
- **Run:** the work of agents on one task.

## Design

### When runs wait

| What happens | What the system does |
| --- | --- |
| Some of the limit is left | Runs start and work as usual, also at 99% |
| The limit is used up | Runs wait and go on by themselves after the reset |
| Claude or Codex is overloaded | Fewer runs start at once. After some starts that work, more again |

Claude and Codex are counted separately. When one is used up, runs with the other go on.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| The limit ends in the middle of several runs | Each keeps its files and its conversation, and goes on after the reset |
| The numbers are missing or old | Runs start as usual. The refusal of Claude or Codex itself says that the limit is used up |

**Decision:** approved

## Limitations

- What you use yourself in Claude or Codex counts too, because the limit is shared.
- Agents do not switch to another AI when a limit ends.

**Decision:** approved


## How it is built

The queue and the paused sessions already ask one function whether an agent may start: `answer_start` in `adapters/sqlite/sign_ins.py`. It reads everything in one database transaction. An overload is one more fact that it reads, kept in the provider's row next to [the stored sign-in](stored-sign-in.md).

### A used-up limit

For Claude this worked before. The session waits until one minute after the reset and then continues its conversation, and queued runs of the provider wait too.

- **Codex** says "You've hit your usage limit" without an exact reset. Before, that failed the run. Now Nightdokk asks Codex for its limits at once and waits for the reset it names. Until the reset is known, the session tries once an hour.
- **Old numbers never hold a run.** A number that Nightdokk asked for counts for 2 hours, for queued and for paused runs. A refusal counts until its reset. The footer keeps showing an old 0% until its reset, because that is the last thing that is known.
- **A queued run says why it waits,** and until when if that is known: the reset, or the end of the 2 minutes after an overload. It says so in the place where "Waits for a free place" stands.

### An overload

Claude reports an overload as a 429 without a reset or as a 529. Codex says that its model is at capacity, or that its last status was 429. Before, a 429 held all work of Claude for an hour, and a 529 failed the run at the fourth time.

- **The session waits** 2 minutes, then 5, then 15 minutes after each refusal in a row. It never fails because of an overload. When an agent makes progress, the count starts again.
- **For 2 minutes** no queued run and no paused session of the provider starts.
- **After that fewer start at once.** An agent counts as starting until it has made a tool call, asked a question or finished its answer. Usually up to 3 may start at once. After an overload it is 2, after the next one 1, and never 0. An agent that works does not count any more, so long work never holds up the others.
- **Agents that had started before the last overload** do not lower the number again, because they met the same one. This stays so after every place is back.
- **A refusal while the limit is known to be used up** is no overload. The work waits for the reset, and the number stays as it is.
- **Two starts that work** raise the number by one, up to the usual one.
- **The page shows the earliest next try**, such as "Next try after 12:02". A later overload, or other agents that are starting, can move the real start.
- **Nightdokk asks for the limits at once.** If a limit turns out to be used up, the session waits for its reset instead.

Preparing an agent takes a while, and an overload can come during that time. So a paused session asks once more in the transaction that gives its agent a number. If it is refused, it stays paused.

The start of a single session, your answer, and the next round of a run are never held, as with a sign-out.

### Guarantees

1. No held work starts in the 2 minutes after an overload. The one exception is in "Limits".
2. No held work starts while as many agents are starting as the overload leaves room for.
3. At least one agent may start when the 2 minutes are over, so nothing waits for ever.
4. What an overload changed is still known after a restart.
5. Other providers are not affected.

### Who changes it

| Action | Where | Step in the model |
| --- | --- | --- |
| The log reader saves a line with an overload | `note_output` in `app/sign_ins.py` | an agent meets an overload |
| The log reader saves a line of an agent that works | `note_output` in `app/sign_ins.py` | the line and what it shows are saved |
| A paused session continues | `_resume_with_connection` in `app/limits.py` | a waiting session may start |
| The agent of a paused session is about to start | `note_start` in `app/sign_ins.py` | the paused session is refused and waits again |
| The queue starts a run | `QueueRound.is_held` in `app/queue_gate.py` | a queued run may start |
| A new run is created | `start` in `app/orchestrator_runner.py` | none: it always goes through the queue while the number is lowered |
| A single session, a later round or an answer starts an agent | `launch` in `app/session_executor.py` | an agent that is not held starts |
| An agent ends, pauses or is cancelled | `app/session_executor.py` | an agent ends, or pauses, and shows nothing |
| Nightdokk stops and starts again | `bootstrap.py` | Nightdokk restarts |

An overload and the pause of its session are one write, and so are a line of work and what it raises. If the database refuses one, nothing of it is saved and the line is read again.

### Model

`backend/models/sign_in_model.py` holds these steps too, because it is the same decision. One search starts with three places, three running agents, two queued runs, three overloads and a restart (110,840 states). Another one mixes two overloads with a sign-out. Every guarantee holds, and each of the ten new protections breaks one when it is switched off. One of them is the order of the two questions: a try after a sign-in may be given out only when the overload lets it start, or it blocks all others.

The model leaves out the length of the pauses, because only their order matters.

### Limits

- Antigravity's used-up limit and overload are not recognised, because there is no example of its messages.
- The messages come from the programs of Claude and Codex. No real one was recorded.
- A used-up limit that Claude reports without a reset, while its numbers cannot be read either, looks like an overload. The session then tries every 15 minutes until the reset.
- An overload that comes while a queued run is being prepared does not stop that run. One agent then starts within the 2 minutes. If it is refused too, its session waits and goes on by itself.
- The agent of an answer counts as starting only when it runs, a few seconds after its start began. After an overload one agent too many can start in that time.
- A limit that is given back before its reset still holds the work until the first reset time.
- An agent that starts and then thinks for minutes without a tool call counts as starting during that time.
