# The sign-in of a provider, stored

Status: approved by the owner on 1 January 2027, and built.

## Goal

When a provider is signed out, its work waits instead of failing. It goes on by itself after you sign in.

## Why

Pull request 275 worked the sign-in out on every check, from the states that the sessions had at that moment. When a session moved on, the knowledge went with it, and three reviews each found another such case. Here it is written down once, when an agent shows it.

An earlier version of this design tried again every hour. Nobody but you can sign in, so those tries would only fail. Your sign-in is the event that starts the next try.

## Design

One row per provider:

| Field | What it holds |
| --- | --- |
| `provider` | The provider |
| `counter` | Goes up by one before each start of an agent and with each sign-in, so their order is known without a clock |
| `shown_by` | The number of the newest agent that has shown its sign-in |
| `works` | Whether that agent was signed in |
| `signed_in_at` | The number of your last sign-in |
| `seen_mark` | The last mark of a sign-in that Nightdokk has read |
| `try_session_id` | The session that tries now |

No row means that nothing is known, and nothing waits.

- **An agent shows a sign-out:** `works` becomes false. Its session does not fail. It waits, and later continues the same conversation.
- **An agent shows that it works** (a tool call, a question, a completed answer or a usage limit): `works` becomes true, the try is over, and everything goes on. [An overload](usage-limits.md#an-overload) shows nothing. A try that meets one keeps the try while it waits.
- An agent with a lower number than `shown_by` changes nothing. It can still work with an old sign-in, or still fail with one, after a later agent has shown the opposite.
- **While `works` is false,** queued runs and waiting sessions of this provider start only if you signed in after the agent that showed the sign-out had started (`signed_in_at` is higher than `shown_by`), and only one at a time. That one is the try. Waiting sessions come before queued runs, as after a usage limit.
- **The try is given out at one moment.** The time, the paused sessions, the stored sign-in and the try that runs are read in the same database transaction that saves the new try. The order of the queue needs no lock of the database: only one pass over the queue runs at a time, and nothing else starts or cancels a run meanwhile. What a pass has read before can only make a run wait for the next pass. Reviews of step 4 found several orders in which something read earlier was no longer true when the try was given out.
- **The try ends** when it shows something, or when its session is over. If it ended without showing anything, for example because its start failed, the next one tries.

The start of a single session, of a later step of a run or after an answer is never held. If such an agent works, it proves the sign-in like any other. If it shows a sign-out, its session waits like every other session that met one.

### How Nightdokk learns of a sign-in

`npm run auth:<provider>` writes a mark when the sign-in has succeeded: the file `sign-ins/<provider>` next to the database, with a new random value each time. It is written under another name first and then renamed, so Nightdokk never reads half a mark. Nightdokk reads the files every second, and compares the value with `seen_mark`. A new value is a new sign-in, and both are saved in one write. It also reads the mark of a provider before each agent of it gets its number. Otherwise an old sign-in that is read late would get a higher number than an agent that has shown a sign-out since, and would start a try for nothing. Only one of the two readers works at a time, from reading the file to saving its value. Otherwise one of them could save an old mark after the other has saved a newer one, and the old one would count as a new sign-in. Nothing deletes the file, so a restart at any moment loses nothing, and reading the same mark twice does nothing.

An API call instead of a file would need the file as well, for the time when Nightdokk does not run.

If you sign in another way, or the mark cannot be written, **Try again** does the same as a mark. It stands where the sign-out is shown.

### Guarantees

1. After a known sign-out, no queued run and no waiting session of the provider starts before a sign-in or **Try again**. Two exceptions are accepted, because each costs one try for nothing, after which everything waits again: a mark that could not be read in time, and a sign-in within the few milliseconds between reading the mark and giving the agent its number. Only a lock shared by the command and Nightdokk would close the second one.
2. Only one of them tries at a time, until an agent has shown that the sign-in works. A queued run never tries while a paused session of the provider is due to continue.
3. What an agent showed stays known, whatever happens to its session, its run or Nightdokk. The newest agent decides. A session with a conversation that meets a sign-out waits and does not fail.
4. After a sign-in that Nightdokk was told of, the work goes on without you, also after a restart in between.
5. Work never waits for ever: there is always a sign-in or **Try again** that lets it go on.

Work that was already starting when the sign-out was saved is not held. So up to three agents can meet the same sign-out. They wait afterwards, and none fails.

### Who changes it

| Action | Where | Step in the model |
| --- | --- | --- |
| The log reader saves a line that shows a sign-out or a working agent | `_record_line` in `app/sessions.py` | the line and what it shows are saved |
| A waiting session continues | `_resume_due` in `app/limits.py` | a waiting session may start, the paused try may go on |
| The queue starts a run, or a new run starts at once | `_start_queued` and `start` in `app/orchestrator_runner.py` | a queued run may start |
| A start fails | `_fail_unstarted` in `app/orchestrator_runner.py`, `hold_for_problem` in `app/session_executor.py` | the start fails, an agent pauses and shows nothing |
| A single session, a later step or an answer starts an agent | `launch` in `app/session_executor.py` | an agent that is not held starts |
| An agent ends, is cancelled, archived or stopped | `app/session_executor.py` | an agent ends and shows nothing |
| The try loses its connection | `hold_for_connection` in `app/recovery.py` | an agent pauses and shows nothing |
| You sign in with the command | `scripts/run.mjs`, then the background loop | you sign in, the sign-in is stored |
| You sign in another way | outside Nightdokk | you sign in, and Nightdokk is not told |
| You press **Try again** | the API | you press Try again |
| The provider signs you out | outside Nightdokk | the provider signs you out |
| Nightdokk stops and starts again | `bootstrap.py` | Nightdokk restarts |
| Old sessions are deleted | `app/retention.py` | none: a missing session is a try that is over |

### What can fail

| Failure | What happens |
| --- | --- |
| The mark cannot be written | The command says that the sign-in worked and that you have to press **Try again** |
| The mark cannot be read | It is read again a second later, and the log says so once. Agents still start meanwhile, because their work does not need the mark. If one of them shows a sign-out before the mark can be read, the old sign-in counts as newer and allows one try for nothing. That try is signed out too, and everything waits again |
| The database refuses the line | The line, the wait of the session and the row are one write, so none is saved. The line is read again |
| The database refuses the sign-in | `seen_mark` is not saved either, so the same mark counts again a second later. An agent that is about to start does not start before its provider's sign-in is saved |
| The database refuses the try | The work does not start and waits for the next round |
| Nightdokk stops between the try and the start of its agent | A waiting session is still the try and starts next time. A queued run has no session yet, so the next one may try |
| The try fails for another reason | It fails alone, and the next one tries |

Nothing is created that somebody has to clean up. Nothing waits for an outside call while the database is locked.

## Model

`backend/models/sign_in_model.py` tries every order of these steps: one queued run, one waiting session, one agent that is not held, one sign-out, one sign-in that Nightdokk is not told of, one pause of an agent and one restart, with two places. A paused session becomes due only after some time, so sessions can pause and become due between any two steps. That is 59,752 states. It also starts from an earlier sign-in whose mark is not read yet (14,269 states), and from the same after another sign-out (41,551 states). Every guarantee holds. When one of its fifteen protections of the sign-in is switched off, it finds a broken guarantee each time. Without the one moment, a queued run tries before a paused session, both when a session pauses in between and when only time passes.

It changed the design: a try has to end when another agent proves the sign-in, or it would block a later one. The review of this design added to the model that every session that meets a sign-out waits, that a mark is read late or by two readers, that a paused try is cancelled, and that no session gets lost and no more agents run than there are places.

It leaves out: other providers, because each has its own row; a refused write, because it changes nothing and is done again; a mark that cannot be read, and a sign-in between reading the mark and numbering the agent, which are the two accepted exceptions; and more than one restart.

The model also covers [fewer starts after an overload](usage-limits.md#how-it-is-built), which is the same decision.

## Order of the pull requests

1. This design and its model.
2. Claude's other message of a sign-out, `Not logged in`, is recognised. Today only an expired login is.
3. The row, what agents show, and the mark of `npm run auth:<provider>`. Nothing waits yet.
4. Queued runs and sessions wait for a sign-in, with **Try again** in the API.
5. The page shows the sign-out and **Try again**.

Work waits only from step 4 on, when both ways to release it exist.

## Limits

- **Only Claude shows a sign-out today.** Codex and Antigravity report a general error, so their work still fails until their output is recognised too. That is a later pull request and needs a recorded example of each.
- All checkouts of Nightdokk on a computer share the sign-ins, but the mark reaches only the one whose database the command finds. The others need **Try again**.
- A session that was signed out before the agent reported a conversation still fails, because there is nothing to continue.

## Checked

A signed-out Claude Code 2.1.346 was started in an empty container and then resumed: it reports its conversation before the sign-out, keeps it, and finds it again. That it also goes on after a sign-in was not tried.
