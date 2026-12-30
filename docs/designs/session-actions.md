# One rule for every action on a session

Draft of 2026-12-30, waits for approval. Nothing of it is built yet.

## Goal

When you cancel a session, it ends as cancelled, whatever else happens at that moment. When you answer an agent, it gets your answer once. A session ends when you or the orchestrator say so, not when the agent stops talking. Neither depends on whether Podman answers just then or Nightdokk restarts.

A **session** here is one agent at work in its own container. Each step of an orchestrator run is a session too, not only the ones on the Sessions page.

## Why

### What goes wrong today

A session is changed from several places: your buttons, the reader of the agent's log, the timer for stalled sessions, the resume after a limit, the cleanup of containers, and the recovery after a restart. Each stops or starts containers and saves the result itself, and each has to check what the others are doing. This has consequences you can see:

- **A cancel can be refused.** It waits up to 60 seconds for a start under way and then answers with an error, and the agent goes on. It is also refused while Podman does not answer.
- **A restart forgets a cancel.** That a cancel is under way is known only in memory. If Nightdokk stops at that moment, the session goes on after the restart.
- **A slow answer holds up the others.** Replies are handled one at a time across all sessions.
- **An answer is refused while Podman does not answer.** You have to send it again yourself.
- **An agent ends its own session.** When it stops without a question, the session is closed for good and you cannot write to it again. A coordinator could not lead a run this way, and a work agent could not continue after your feedback.

### Why now

Pausing a run and writing to a working agent add two more ways to stop and start an agent. With today's code, each new action has to be checked against all the others.

## Design

### Words

- An **action** is what should happen to a session: start, reply, resume, pause, end of an answer, failure, cancel, or archive. It comes from you, from the orchestrator, or from Nightdokk itself, for example when an agent has ended its answer.
- A **message** is the text an agent gets. Only a start, a reply, and a resume carry one.
- A **state** is how things are with the session now. The [table below](#states) lists them.
- The **executor** is the part of Nightdokk's code that carries out actions. It is not an agent.

For example, you send the action "reply" with the message "use the second option". When it is carried out, the state is Working.

### How it works

1. An action is saved in the database and is **waiting**. Nothing else happens yet.
2. The executor of that session carries it out: it stops the containers that are not needed, starts one if the action needs it, and saves the new state.
3. The action then has a **result**, saved together with the state: done, failed, or replaced by a cancel. It is no longer waiting.

If Podman fails or Nightdokk restarts before step 3, the action is still waiting, and the executor tries again. If a start keeps failing, its result is failed, and the session shows the error.

There is no long queue. A session has at most one waiting action, and there are two rules for the next one:

- A cancel replaces the action that waits.
- Anything else is refused and not saved, and the sender is told why.

Example: you cancel while Podman does not answer. The cancel is saved, and the session shows that it is being cancelled. When Podman answers, the executor stops the container and saves the state Cancelled. If you restart Nightdokk in between, the result is the same.

### States

These are the words you already see on the screen. No new one is added.

| State | What it means | Can it go on? |
|---|---|---|
| Working | The agent works, or its container is starting | Yes |
| Needs you | The agent asked a question or needs a permission | Yes, with your reply |
| Paused | You paused it, or it waits for a limit | Yes, with a resume |
| Done | The agent ended its answer and asked nothing | Yes, with your next message |
| Failed | An error that cannot be repeated, or too many tries | No, final |
| Cancelled | You cancelled it | No, final |
| Archived | You or the orchestrator closed it | No, final |

This is the state of one agent's session, not of a run. A run has a stage as well: a run in Review waits for your decision, and the sessions of its agents are Done at that time.

### Who closes a session

An agent never closes its own session. When it ends its answer, the session is Done or Needs you, and the next message continues the same conversation. Only the one who started a session archives it:

- **You**, for a session in which you talk to an agent directly.
- **The orchestrator**, for the sessions of a run. It archives them when the run is over, for example after you approved it in Review. Until then your feedback can send a work agent back into the same conversation.

A session that is Working cannot be archived. Cancel it, or wait until it is Done.

### Containers

Each container that Nightdokk starts for an agent has labels: which copy of Nightdokk started it, for which session, and for which action. Nightdokk asks Podman for all containers with its own label, on the whole computer. It does not count or touch any other container. Nightdokk itself does not run in a container.

Each agent of a run has its own session and container. So when a work agent has finished and the coordinator still works, the first container is stopped and the second one runs.

What is kept when no agent works:

| State | Container | Conversation and files |
|---|---|---|
| Needs you, Paused, or Done | Stopped, and removed later | Kept. A message or a resume starts a new container that continues with both |
| Failed, Cancelled, or Archived | Stopped, and removed later | Not needed for this session any more, so the files can be deleted |

What an agent had only inside the container, such as a program it installed or a server it started, is gone when the container stops.

### Rules

| Rule | Why |
|---|---|
| Only the executor starts, stops, or removes the containers of a session | Two actions could otherwise stop and start containers at the same time |
| Nothing replaces a cancel | You asked to stop, so an agent that finishes at that moment must not undo it |
| An action about a running agent names the container it was decided on | A late report about an old container would otherwise end the new one |
| Before it saves a state, the executor checks that the same action still waits | You may have cancelled while it was starting a container |
| Containers are stopped before a final state is saved | An agent could otherwise go on working in a session that is shown as over |
| Only the one who started a session archives it | An agent does not know whether you or a review will ask for more |
| After a restart, the executor first looks for a container with the number of the waiting action | That agent already has the message, so it must not be sent again |
| A container is created first and started in a second step | A start that Podman finishes late can still be prevented |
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
2. Each running container belongs to a session that is Working or has a waiting action.
3. A session has at most one waiting action.
4. A session in a final state has no waiting action.
5. If you cancelled a session, it is Cancelled or its cancel is waiting.

At every call to Podman:

6. A message is given to at most one container that starts.
7. While one call changes the containers of a session, no other call does.
8. Nightdokk stops the container of a Working session only if that session has a waiting action.

At every change of state:

9. A final state never changes.
10. A session becomes Done only if its container was started.
11. A session becomes Archived only from Needs you, Paused, or Done, by an action of the one who started it.

When Podman and the database answer again and every executor has stopped working:

12. No session has a waiting action.

### How they are checked

One property test runs the real code with a real database, a fake Podman, and a fake agent. It does random actions in a random order, lets calls fail or answer late, and restarts Nightdokk in between. The fake Podman writes down every call. After every step the test checks 1 to 11. At the end it stops the failures, lets the executors finish, and checks 12.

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
- Containers may still run for a while after a cancel is accepted, as long as Podman does not answer. The session shows this.
- The model covers one session with at most two starts. It leaves out the preparation of the clone, the network, attachments, and a container that somebody removes by hand.

## Acceptance criteria

- A cancel sent while a session starts, while Podman does not answer, and just before Nightdokk stops ends the session as cancelled each time
- The page shows that a session is being cancelled until its container has stopped
- A cancel wins when the agent finishes at the same moment
- A late report about an old container changes nothing
- Nightdokk is stopped at every step of a start and of a reply, and the agent never gets the message twice
- A reply sent while Podman does not answer reaches the agent when Podman answers
- A slow reply in one session does not delay a reply in another
- A start that failed shows its error in the session
- After an agent has ended its answer, you can write to it again in the same conversation
- The sessions of a run stay open until the run is over
- The property test checks all guarantees
- No code outside the executor starts, stops, or removes a container of a session

## Sources

- **[Model of this design](../../backend/models/session_action_model.py).** It tries every order in which the actions and the executor can take their steps, with failures and restarts. It found no broken guarantee, the largest search with about 800,000 states. Without any one of its 14 protections it finds a broken one. It shows that the design holds, not that the code will follow it, so the code needs tests of its own.
- **[T3 Code](https://github.com/pingdotgg/t3code).** It saves a command together with everything that has to follow from it, and carries that out afterwards, so a restart loses nothing. The saved action follows the same idea.
