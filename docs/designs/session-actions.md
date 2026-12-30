# One rule for every action on a session

Draft of 2026-12-30, waits for approval. Nothing of it is built yet.

## Goal

When you cancel a session, it ends as cancelled, whatever else happens at that moment. When you answer an agent, it gets your answer once. Neither depends on whether Podman answers just then or Nightdokk restarts.

### What goes wrong today

A session is changed from several places: your buttons, the reader of the agent's log, the timer for stalled sessions, the resume after a limit, the cleanup of containers, and the recovery after a restart. Each stops or starts containers and saves the result itself, and each has to check what the others are doing. This has consequences you can see:

- **A cancel can be refused.** It waits up to 60 seconds for a start under way and then answers with an error, and the agent goes on. It is also refused while Podman does not answer.
- **A restart forgets a cancel.** That a cancel is under way is known only in memory. If Nightdokk stops at that moment, the session goes on after the restart.
- **A slow answer holds up the others.** Replies are handled one at a time across all sessions.
- **An answer is refused while Podman does not answer.** You have to send it again yourself.

### Why now

Pausing a run and writing to a working agent (`run-pause`, `run-message`) add two more ways to stop and start an agent. With today's code, each new action has to be checked against all the others.

## Design

### How it works

1. An action only saves in the database what should happen to the session. This is its **wish**: run, complete, fail, pause (for a question or a limit), or cancel. It touches no container.
2. One **worker** per session reads the wish and carries it out: it stops the containers that are not needed, starts one if the wish is to run, and saves the new state.
3. If a step fails or Nightdokk restarts, the wish is still in the database, and the worker tries again.

Example: you cancel while Podman does not answer. The wish "cancel" is saved, and the session shows that it is being cancelled. When Podman answers, the worker stops the container and saves the session as cancelled. If you restart Nightdokk in between, the result is the same.

### Rules

| Rule | Why |
|---|---|
| Only the worker starts, stops, or removes containers of a session | Two actions could otherwise stop and start containers at the same time |
| Nothing replaces a cancel. A cancel replaces any other wish | You asked to stop, so an agent that finishes or fails at that moment must not undo it |
| A wish about a running agent names the container it was decided on | A late report about an old container would otherwise end the new one |
| Before it saves a state, the worker checks that the wish is still the same | You may have cancelled while it was starting a container |
| Containers are stopped before the end of a session is saved | An agent could otherwise go on working in a session that is shown as over |
| Each container carries the number of the wish that started it | After a restart the worker finds a container that already got your message, and does not send the message again |
| A container is created first and started in a second step | A start that Podman finishes late can still be prevented |
| Every call to Podman has a time limit | A call that never answers would stop the worker for ever |

The last two are already built.

### Decisions

| Decision | Reason | What else was considered |
|---|---|---|
| Save a wish and let one worker carry it out | One place to get right, and a new action only saves a wish | A lock per session. It is a smaller change, about 250 to 350 lines, but a cancel can still be refused after a long wait and is still lost at a restart |
| A cancel is accepted at once and finished later | You do not have to watch Podman and press again | Refuse it while Podman does not answer, as today |
| Replies are handled one at a time for each session | Sessions do not depend on each other | One at a time across all sessions, as today. No reason for it was recorded |
| A reply is saved while Podman does not answer, and sent when it does | Your text is not lost, and you do not have to come back | Refuse it, as today |
| Four steps, one pull request each | Each step can be checked and used on its own | One large change, which is hard to review |

### What you see

- The button **Cancel** answers at once, and the session shows that it is being cancelled until its container has stopped.
- After a start or a reply, the session shows that it is starting. If the start fails, the error appears in the session, not as an answer to the button.
- If Podman does not answer, the session says that it waits for it.

### Steps

| Step | What it does | What changes for you |
|---|---|---|
| 1. `session-worker` | Every action goes through the worker but still waits for the result. The old checks between actions are removed | Nothing |
| 2. `saved-cancel` | A cancel becomes a saved wish | A cancel is never refused because the session is busy or Podman is away, and survives a restart |
| 3. `saved-endings` | The end of a session, the stop of a stalled one, and a wait for your answer or a limit become saved wishes | Nothing in normal use. A late report about an old container no longer changes anything |
| 4. `saved-starts` | A new session, a reply, and a resume become saved wishes | A reply waits for Podman, holds up no other session, and is never given to an agent twice |

Nightdokk works after each step, so the work can stop after any of them. The guarantees below hold fully only after the fourth.

Step 1 has the highest risk and gives you nothing visible: it changes the start, the cancel, and the recovery at once. The other three need it.

### How it was checked

A [model](../../backend/models/session_wish_model.py) tries every order of these steps, with failures and restarts. It found no broken guarantee, the largest search with about 2 million states. Without any one of its 14 protections it finds a broken one. It shows that the design holds, not that the code will follow it: each step also needs tests on the real code.

## Guarantees

Cancel:

1. A session with an accepted cancel ends as cancelled, never as completed or failed.
2. No container of a cancelled session runs.

Agents:

3. At most one agent works in a session.
4. A message is given to an agent at most once.
5. A session that is running keeps its container: no cleanup and no late report stops it.

Order:

6. At most one action changes the containers of a session at a time.
7. A finished session never changes its state again.
8. A session ends because of what its agent did only if that agent really ran.

Nothing is left over:

9. Every saved wish is carried out once Podman and the database answer, or it is replaced by a cancel or by the failure of the session.
10. When nothing is left to do, no container runs that no session needs.

## Out of scope

- A new session or a new run while Podman does not answer. It is still refused. [Decision 17](../roadmap.md#5-decisions) is about the run.
- How often and how long a session tries again after an error of the provider. This is decision 18.
- Pausing a run and writing to a working agent. They are built on top of this.
- Several messages waiting for one session. A second reply to the same question is refused, as today.

## Accepted limits

- "At most once" also means that a message can get lost: if a container stops right after it started, the message is not sent again by itself, because nobody knows how much the agent did with it.
- A cancel cannot be taken back.
- Containers may still run for a while after a cancel is accepted, as long as Podman does not answer. The session shows this.
- The model covers one session with at most two starts. It leaves out the preparation of the clone, the network, attachments, and a container that somebody removes by hand.

## Acceptance criteria

- A cancel sent while a session starts, while Podman does not answer, and just before Nightdokk stops ends the session as cancelled each time
- The page shows that a session is being cancelled until its container has stopped
- A cancel wins over an end of the agent saved at the same moment
- A late report about an old container changes nothing
- Nightdokk is stopped at every step of a start and of a reply, and the agent never gets the message twice
- A reply sent while Podman does not answer reaches the agent when Podman answers
- A slow reply in one session does not delay a reply in another
- A start that failed shows its error in the session
- No code outside the worker starts, stops, or removes a container of a session
