# One rule for every action on a session

Draft of 2026-12-30, waits for approval. Nothing of it is built yet.

## Goal

When you cancel a session, it ends as cancelled, whatever else happens at that moment. When you answer an agent, it gets your answer once. A session ends when you or the orchestrator say so, not when the agent stops talking. Neither depends on whether Podman answers just then or the system restarts.

A **session** here is one agent at work in its own container. Each step of an orchestrator run is a session too, not only the ones on the Sessions page.

## Why

### What goes wrong today

A session is changed from several places: your buttons, the reader of the agent's log, the timer for stalled sessions, the resume after a limit, the cleanup of containers, and the recovery after a restart. Each stops or starts containers and saves the result itself, and each has to check what the others are doing. This has consequences you can see:

- **A cancel can be refused.** It waits up to 60 seconds for a start under way and then answers with an error, and the agent goes on. It is also refused while Podman does not answer.
- **A restart forgets a cancel.** That a cancel is under way is known only in memory. If the system stops at that moment, the session goes on after the restart.
- **A slow answer holds up the others.** Replies are handled one at a time across all sessions.
- **An answer is refused while Podman does not answer.** You have to send it again yourself.
- **An agent ends its own session.** When it stops without a question, the session is closed for good and you cannot write to it again. A coordinator could not lead a run this way, and a work agent could not continue after your feedback.

### Why now

Pausing a run and writing to a working agent add two more ways to stop and start an agent. With today's code, each new action has to be checked against all the others.

## Design

### Words

- An **action** is what should happen to a session: start, reply, resume, pause, end of an answer, failure, cancel, or archive. It comes from you, from the orchestrator, or from the system itself, for example when an agent has ended its answer.
- A **message** is the text an agent gets. Only a start, a reply, and a resume carry one.
- A **state** is how things are with the session now. The [table below](#states) lists them.
- A **status** is how things are with one action. The [table below](#statuses-of-an-action) lists them. States of a session start with a capital letter, statuses of an action do not.
- The **executor** is the part of the system that carries out actions. It is not an agent.

For example, you send the action "reply" with the message "use the second option". The state is Working as soon as the action is accepted.

### How it works

1. An action is saved in the database and is **waiting**. If it carries a message, the session is Working from then on. No container has changed yet.
2. The executor of that session carries it out: it stops the containers that are not needed, starts one if the action needs it, and saves the new state.
3. The action gets the status **carried out**, saved together with the state. It is no longer waiting.

If Podman fails or the system restarts before step 3, the action is still waiting, and the executor tries again. If a start, a reply, or a resume keeps failing, the executor gives it up, and the session shows the error. Every other action is tried until it is carried out or replaced.

A session has at most one waiting action, so nothing has to be sorted. There are four rules for the next one:

- An archive replaces any other action that waits.
- A cancel replaces any other action that waits, except an archive.
- A second cancel or a second archive changes nothing and is not saved. You see that the first one is still being carried out, not an error.
- Anything else is refused, and the sender is told why. A refused action is not saved in the history, and the one that waits goes on waiting. The text of a refused message stays in the box, so that you can send it later.

The database keeps every action that was accepted, in its order. This is a history, not a queue: at most one action in it is waiting, and the others are over.

Each session has its own executor. Sessions work at the same time and do not wait for each other. Only inside one session is everything done one after another.

Example: you cancel while Podman does not answer. The cancel is saved, and the session shows that it is being cancelled. When Podman answers, the executor stops the container and saves the state Cancelled. If you restart the system in between, the result is the same.

### Statuses of an action

| Status | What it means | Can it change? |
|---|---|---|
| waiting | It is accepted and not finished yet | Yes, to one of the others |
| carried out | The executor finished it | No |
| given up | A start, a reply, or a resume failed too often | No |
| replaced | A cancel or an archive came before it was finished | No |

A refused action has no status, because it is not saved.

### States

These are the words you already see on the screen. No new one is added.

| State | What it means |
|---|---|
| Working | The agent works, or your message was accepted and its container is about to start |
| Needs you | The agent asked a question or needs a permission |
| Paused | You paused it, or it waits for a limit |
| Done | The agent ended its answer and asked nothing |
| Failed | The last work ended with an error |
| Cancelled | You stopped the last work |

A state only says how the last work ended. In every state you can write the next message, and the agent goes on in the same conversation. Nothing goes on by itself after a cancel or a failure.

This is the state of one agent's session, not of a run. A run has a stage as well: a run in Review waits for your decision, and the sessions of its agents are Done at that time.

### Where each action leads

When an action is carried out, the session is saved like this in the same moment:

| Action | The session after it |
|---|---|
| Start, reply, or resume | Working |
| Pause | Paused |
| End of an answer | Needs you if the agent asked something, else Done |
| Failure | Failed |
| Cancel | Cancelled |
| Archive | Marked as archived. The state is Cancelled if the agent was working, else it stays as it was |

### Archive

Archived is not a state but a mark, and the only thing that closes a session. An archived session can be read, keeps its last state, and never comes back. To go on with its topic, start a new session.

A session can be archived at any time. The archive is an action like the others: it is saved, waits for the executor, and is carried out. If the agent is working, the executor stops it first, as with a cancel. Only then is the session archived.

Only the one who started a session archives it, never the agent in it:

- **You**, for a session in which you talk to an agent directly. Until then it stays in the list of active sessions. It has no running container unless its agent works, so an open session only takes up disk space.
- **The orchestrator**, for the sessions of a run. When a run is Done or Cancelled, the archive of each of its sessions is saved together with the end of the run, so none is forgotten. A run in Review is not over, and a Failed run can be tried again, so their sessions stay open.

### Containers

Each container that the system starts for an agent has labels: which copy of the system started it, for which session, and for which action. The system asks Podman for all containers with its own label, on the whole computer. It does not count or touch any other container. The system itself does not run in a container.

Each agent of a run has its own session and container. So when a work agent has finished and the coordinator still works, the first container is stopped and the second one runs.

What is kept when no agent works:

| Session | Container | Conversation and files |
|---|---|---|
| Not archived | Stopped, and removed later | Kept. A message or a resume starts a new container that continues with both |
| Archived | Stopped, and removed later | Not needed for this session any more, so the files can be deleted |

The project files are in a folder on your disk, not in the container. So a new container finds them as they were left, also the changes that are not committed.

No other session uses the folder of a session in which you talk to an agent directly. The agents of a run work on the same change, so they share one folder and take turns. The coordinator can only read it. When a work agent is called again, it may find changes that another agent of its run made meanwhile.

What an agent had only inside the container, such as a program it installed or a server it started, is gone when the container stops.

### Rules

| Rule | Why |
|---|---|
| Only the executor starts, stops, or removes the containers of a session | Two actions could otherwise stop and start containers at the same time |
| Only an archive replaces a cancel, and nothing replaces an archive | You asked to stop, so an agent that finishes at that moment must not undo it |
| A resume after a limit names the state it was decided on | You may have cancelled just before, and the agent must not start again by itself |
| An action about a running agent names the container it was decided on | A late report about an old container would otherwise end the new one |
| Before it saves a state, the executor checks that the same action still waits | You may have cancelled while it was starting a container |
| A session is Working from the moment a message is accepted, before a container starts | An agent could otherwise work in a session that is shown as over |
| Containers are stopped before the end of an answer, a failure, or a cancel is saved | An agent could otherwise go on working in a session that is shown as over |
| Only the one who started a session archives it | An agent does not know whether you or a review will ask for more |
| After a restart, the executor first looks for a container with the number of the waiting action | That agent already has the message, so it must not be sent again |
| A container is created first and started in a second step | A start that Podman finishes late can still be prevented |
| In a run, the next agent that can write starts only when the container of the previous one has stopped | Two agents could otherwise change the same files at the same time |
| Every call to Podman has a time limit | A call that never answers would stop the executor for ever |

The last two are already built.

### Decisions

| What we will do | Why |
|---|---|
| Save every action in the database, and let one executor per session carry it out | A saved action survives a restart. Containers are changed in one place, so a new action, such as a pause, only has to be saved |
| Accept a cancel at once and finish it as soon as Podman allows | You press once and do not have to watch whether Podman is back |
| Handle replies one at a time for each session | Sessions do not depend on each other, so a slow one holds up no other |
| Let only you or the orchestrator close a session | A run waits in Review until you approve it or ask for changes, so its agents must still be reachable |
| Save a reply also while Podman does not answer, and give it to the agent when Podman is back | Your text is not lost, and you do not have to send it again |

### What you see

- The button **Cancel** answers at once, and the session shows that it is being cancelled until its container has stopped.
- After a start or a reply, the session shows that it is starting. If the start fails, the error appears in the session, not as an answer to the button.
- If Podman does not answer, the session says that it waits for it.

## Guarantees

After every step, in the database and in Podman's list of labelled containers:

1. A session has at most one running container.
2. A container runs only in a session that is Working.
3. Of all saved actions of a session, at most one is waiting.
4. Once the archive of a session is carried out, no action of that session is waiting.
5. Every accepted action is waiting, carried out, given up, or replaced.
6. When an action is carried out, the session is saved as the table [Where each action leads](#where-each-action-leads) says.
7. Only a start, a reply, or a resume can be given up.
8. If a run is Done or Cancelled, each of its sessions got an archive.
9. A folder with project files belongs to one session, or to the sessions of one run.
10. At most one running container can write to such a folder.

At every call to Podman:

11. No message is given to an agent a second time.
12. If a session already has a conversation, each new container continues that conversation.
13. Each new container of a session gets the same folder with project files as the one before.
14. The containers of one session are changed one at a time.
15. The container of a Working session is stopped only if that session has a waiting action.

At every change of a session:

16. An archived session does not change.
17. A session becomes Done only if its container was started.
18. A session is archived only by the one who started it.
19. An archive is never replaced.
20. A cancel is replaced only by an archive.

When Podman and the database answer again and every executor has stopped working:

21. No session has a waiting action.

### How they are checked

One property test runs the real code with a real database, a fake Podman, and a fake agent. It does random actions in a random order, lets calls fail or answer late, and restarts the system in between. The fake Podman writes down every call, with the conversation that the container was told to continue, its folder, and whether it can write there. After every step the test checks 1 to 20. At the end it stops the failures, lets the executors finish, and checks 21.

Other tests do not repeat these checks. When the property test fails, it prints a short list of steps that breaks a guarantee.

## Out of scope

- When the files of a closed session are deleted, and what happens to changes that were not committed.
- The run of an orchestrator as a whole: its queue, which step comes next, and approvals. The orchestrator still decides which session starts.
- A new session or a new run while Podman does not answer. It is still refused.
- How often and how long a session tries again after an error of the provider.
- Pausing a run and writing to a working agent. They are built on top of this.
- A queue of several messages for one session. A second reply to the same question is refused, as today.

## Accepted limits

- "At most once" also means that a message can get lost: if a container stops right after it started, the message is not sent again by itself, because nobody knows how much the agent did with it.
- A cancel cannot be taken back.
- A session that nobody archives keeps its files. There is no reminder yet.
- An agent that failed before its conversation began has nothing to go on with, so the next message fails too.
- Containers may still run for a while after a cancel is accepted, as long as Podman does not answer. The session shows this.
- The model covers one session with at most two starts. It leaves out the preparation of the clone, the network, attachments, and a container that somebody removes by hand.

## Acceptance criteria

- A cancel sent while a session starts, while Podman does not answer, and just before the system stops ends the session as cancelled each time
- The page shows that a session is being cancelled until its container has stopped
- A cancel wins when the agent finishes at the same moment
- Several cancels in a row have the same effect as one
- A late report about an old container changes nothing
- The system is stopped at every step of a start and of a reply, and the agent never gets the message twice
- A reply sent while Podman does not answer reaches the agent when Podman answers
- A slow reply in one session does not delay a reply in another
- A start that failed shows its error in the session
- After an agent has ended its answer, you can write to it again in the same conversation
- The sessions of a run stay open until the run is over, and all of them are archived then
- After a cancel or a failure, you can write to the agent again
- An agent that works is stopped when you archive its session
- A change that is not committed is still there after a reply, a pause, a cancel, and a restart
- The property test checks all guarantees
- No code outside the executor starts, stops, or removes a container of a session

## Sources

- **[Model of this design](../../backend/models/session_action_model.py).** It tries every order in which the actions and the executor can take their steps, with failures and restarts. It found no broken guarantee, the largest search with about 3 million states. Without any one of its 15 protections it finds a broken one. It shows that the design holds, not that the code will follow it, so the code needs tests of its own.
- **[T3 Code](https://github.com/pingdotgg/t3code).** It saves a command together with everything that has to follow from it, and carries that out afterwards, so a restart loses nothing. The saved action follows the same idea.
