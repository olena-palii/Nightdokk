# The sign-in of a provider, stored

Status: proposed. No code yet.

## Goal

When a provider is signed out, its queued runs wait instead of failing one after the other. One run an hour tries, and the queue goes on by itself once a try works.

## Why

Pull request 275 worked the sign-in out on every check, from the states that the sessions had at that moment. When a session moved on, the knowledge went with it, and three reviews each found another such case. Here it is written down once, when an agent shows it.

## Design

One row per provider:

| Field | What it holds |
| --- | --- |
| `provider` | The provider |
| `agent_started_at` | When the agent started that told us last |
| `works` | Whether that agent was signed in |
| `next_try_at` | Before this moment no queued run of the provider starts. Empty while `works` is true |

No row means that nothing is known, and the queue does not wait.

- **A line of output shows a sign-out:** `works` becomes false, and the next try is an hour later.
- **A line of output shows that the agent works** (a tool call, a question, a completed answer or a usage limit): `works` becomes true, and the queue goes on.
- **A queued run starts while `works` is false:** the next try moves to an hour from now, before the agent starts.
- An agent that started before `agent_started_at` changes nothing. It can still work with an old sign-in, or still fail with one, after a later agent has shown the opposite.

This replaces the last failure, last proof and last try as three separate times. The queue needs only the newest answer and the next try, and two times can contradict each other.

The rule that a run proves the sign-in after 10 minutes is gone. An agent calls a tool or answers long before, and the rule caused several of the findings.

### Guarantees

1. While a provider is known to be signed out, at most one queued run of it starts in an hour, however that run ends.
2. What an agent showed stays known, whatever happens to its session, its run or Nightdokk.
3. The newest agent decides. An older one never overrules it.
4. The queue is never stuck: at the latest an hour after the last failure or try, the next run starts.
5. Runs of other providers, single sessions, later steps, answers and paused runs do not wait for it.

### Who changes it

| Action | Where | Step in the model |
| --- | --- | --- |
| The log reader saves a line that shows a sign-out or a working agent | `_record_line` in `app/sessions.py` | the line and what it shows are saved |
| The queue starts a run | `_launch_queued` in `app/orchestrator_runner.py` | a queued run may start, its agent starts |
| A new run starts at once | `start` in `app/orchestrator_runner.py` | the same, because both hold the runner's lock |
| That start fails | `_fail_unstarted` in `app/orchestrator_runner.py` | the start fails, and its run with it |
| A single session, a later step, a retry, an answer or a resume starts an agent | `_launch` in `app/sessions.py` | an agent outside the queue starts |
| An agent ends, is cancelled or is stopped without showing anything | `app/session_executor.py` | an agent ends and shows nothing |
| Nightdokk stops and starts again | `bootstrap.py` | Nightdokk restarts |
| You sign in, or the provider signs you out | outside Nightdokk | you sign in, the provider signs you out |
| Old sessions are deleted | `app/retention.py` | none: the row does not depend on sessions |

### What can fail

| Failure | What happens |
| --- | --- |
| The database refuses the line | The line, the end of the session and the row are one write, so none is saved. The line is read again |
| The database refuses the try | The run does not start and stays in the queue until the next round |
| Nightdokk stops between the try and the start | The run stays in the queue and waits up to an hour |
| The try fails for another reason | It fails alone. The next one comes after an hour |

Nothing is created that somebody has to clean up. Nothing waits for an outside call while the database is locked.

### What the code needs

- A migration for the table, and for `launched_at` on `sessions`, because `started_at` keeps the first start and an answer or a resume starts a new agent.
- One call in `_record_line`. `session_states.py` does not have to change.
- A `signed_out` hold in `QueueGate` with `until`. One pass over the queue reads the limits once, so the pass has to remember a try it has just made, or it would start a second run of the same provider.

## Model

`backend/models/sign_in_model.py` tries every order of these steps with two places, three queued runs, two other agents, one sign-out and one restart: 74,740 states. All guarantees hold except the fifth, which it does not check. It also finds a broken guarantee for each of the six protections when that one is switched off.

It leaves out: other providers, because each has its own row; a refused write, because it changes nothing; and real time, which it counts in two steps per hour.

## Limits

- **Only Claude shows a sign-out today.** Codex and Antigravity report a general error, so their queued runs still fail one after the other until their output is recognised too.
- After you sign in again, the queue can wait up to an hour, unless another agent of that provider works first.
- Up to three runs can fail before the first failure is known, because they start together.

## Questions for the owner

1. Is an hour between two tries right?
2. Should the sign-out of Codex and Antigravity be recognised first? It needs a recorded example of each.
