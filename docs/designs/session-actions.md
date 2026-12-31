# One rule for every action on a session

Approved on 2026-12-30. The parts that are not built yet are in the [roadmap](../roadmap.md#foundations).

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
- An action is **accepted** when it is saved in the database, and **refused** when the system decides not to save it. For example, a second cancel is refused, because the first one already does the work. If the database does not answer, the action is neither: you see an error and can send it again.
- The **current container** of a session is the one whose agent got the message of the latest start, reply, or resume.
- A **report** is an action that the system saves about an agent: the end of its answer, its failure, or a pause for a limit.
- A **message** is the text an agent gets. Only a start, a reply, and a resume carry one.
- A **state** says how things are now. A session has a state, and each action has one too, so the text always says which of them it means.
  - A [session state](#session-states) is what you see on the screen, such as Working or Done.
  - An [action state](#action-states) says how far the system is with one action, such as Waiting or Carried out.
- The **executor** is the part of the system that carries out actions. It is not an agent.

For example, you send the action "reply" with the message "use the second option". The action is Waiting at first, and the session is Working at once. When the container runs, the action is Carried out, and the session is still Working.

### How it works

1. An action is saved in the database. Its state is Waiting. If it carries a message, the session is Working from then on. No container has changed yet.
2. The executor of that session carries it out: it stops the containers that are not needed, starts one if the action needs it, and saves the new session state.
3. In the same moment the action becomes Carried out.

If Podman fails or the system restarts before step 3, the action is still Waiting, and the executor tries again. If Podman keeps refusing to create or to start a container, the start, the reply, or the resume becomes Given up, and the session shows the error. While Podman does not answer, the action goes on Waiting. Every other action is tried until it is Carried out or Replaced.

A session has at most one action that is Waiting, so nothing has to be sorted. There are four rules for the next one:

- An archive replaces any other action that waits.
- A cancel replaces any other action that waits, except an archive.
- A second cancel or a second archive changes nothing and is not saved. You see that the first one is still being carried out, and no error.
- Anything else is refused, and the sender is told why. A refused action is not saved in the history, and the one that waits goes on waiting. The text of a refused message stays in the box, so that you can send it later.

The database keeps every action that was accepted, in its order. This is a history, not a queue: at most one action in it is Waiting, and the others are over.

Each session has its own executor. Sessions work at the same time and do not wait for each other. Only inside one session is everything done one after another.

An agent can finish while an action of its session is still Waiting. The system then looks at that agent again when the action is over, so its end is not missed.

Example: you cancel while Podman does not answer. The cancel is saved, and the session shows that it is being cancelled. When Podman answers, the executor stops the container and saves the session state Cancelled. If you restart the system in between, the result is the same.

### Session states

The state of a session says what its agent does, or how its last work ended. These are the words you already see on the screen. No new one is added.

| Session state | What it means |
|---|---|
| Working | The agent works, or your message was accepted and its container is about to start |
| Needs you | The agent asked a question or needs a permission |
| Paused | You paused it, or it waits for a limit |
| Done | The agent ended its answer and asked nothing |
| Failed | The last work ended with an error |
| Cancelled | You stopped the last work |

Every session state except Working only says how the last work ended. You can then write the next message, and the agent goes on in the same conversation. Nothing goes on by itself after a cancel or a failure.

This is the state of one agent's session, not of a run. A run has a stage as well: a run in Review waits for your decision, and the sessions of its agents are Done at that time.

### Action states

The state of an action says how far the system is with it. You do not see it on the screen by itself. It belongs to one action, and a session has a history of many.

| Action state | What it means | Can it change? |
|---|---|---|
| Waiting | It is accepted and not finished yet | Yes, to one of the others |
| Carried out | The executor finished it | No |
| Given up | Podman refused too often to create or to start a container for a start, a reply, or a resume | No |
| Replaced | A cancel or an archive came before it was finished | No |

A refused action has no state, because it is not saved.

### Session state after each action

When an action is over, the session gets a new session state in the same moment. This table connects the two:

| Action | Action state | Session state after it |
|---|---|---|
| Start, reply, or resume | Carried out | Working |
| Start, reply, or resume | Given up | Failed |
| Pause | Carried out | Paused |
| End of an answer | Carried out | Needs you if the agent asked something, else Done |
| Failure | Carried out | Failed |
| Cancel | Carried out | Cancelled |
| Archive | Carried out | Cancelled if the session was Working, else unchanged. The session is also marked as archived |

A Replaced action changes nothing. The cancel or the archive that replaced it does.

### Archive

Archived is not a session state but a mark, and the only thing that closes a session. An archived session can be read, keeps its last session state, and never comes back. It refuses every action, so nothing more is saved in its history. To go on with its topic, start a new session.

A session can be archived at any time. The archive is an action like the others: it is saved, waits for the executor, and is carried out. If the agent is working, the executor stops it first, as with a cancel. Only then is the session archived.

Only the one who started a session archives it, never the agent in it:

- **You**, for a session in which you talk to an agent directly. Until then it stays in the list of active sessions. It has no running container unless its agent works, so an open session only takes up disk space.
- **The orchestrator**, for the sessions of a run. A run is over when it is Done or Cancelled. Then the archive of each of its sessions is saved together with the end of the run, so none is forgotten. A run in Review still waits for you, and a Failed run can be tried again, so neither is over, and their sessions stay open. To close a Failed run, you cancel it: it becomes Cancelled, and its sessions are archived with it.

### Containers

Each container that the system starts for an agent has labels: which copy of the system started it, for which session, and for which action. The system asks Podman for all containers with its own label, on the whole computer. It does not count or touch any other container. The system itself does not run in a container.

Each agent of a run has its own session and container. So when a work agent has finished and the coordinator still works, the first container is stopped and the second one runs.

What is kept when no agent works:

| Session | Container | Conversation and files |
|---|---|---|
| Not archived | Stopped, and removed later | Kept. A message or a resume starts a new container that continues with both |
| Archived | Stopped, and removed later | Not needed for this session any more, so the files can be deleted |

The project files are in a folder on your disk, not in the container. So a new container finds them as they were left, also the changes that are not committed.

No other session uses the folder of a session in which you talk to an agent directly. The agents of a run work on the same change, so they share the folder of the run and take turns. Only a review that changes files, such as mutation testing, works on a copy of its own. The coordinator can only read it. When a work agent is called again, it may find changes that another agent of its run made meanwhile.

What an agent had only inside the container, such as a program it installed or a server it started, is gone when the container stops.

### Rules

| Rule | Why |
|---|---|
| Only the executor starts, stops, or removes the containers of a session | Two actions could otherwise stop and start containers at the same time |
| Only an archive replaces a cancel, and nothing replaces an archive | You asked to stop, so an agent that finishes at that moment must not undo it |
| A resume after a limit names the pause that it ends | You may have cancelled just before, and the agent must not start again by itself |
| A report names the container it is about | A late report about an old container would otherwise end the new one |
| Before it saves a session state, the executor checks that the same action is still Waiting | You may have cancelled while it was starting a container |
| A session is Working from the moment a message is accepted, before a container starts | An agent could otherwise work in a session that is shown as over |
| Containers are stopped before an action that ends the work is Carried out, and before a start, a reply, or a resume is Given up | An agent could otherwise go on working in a session that is shown as over |
| Only the one who started a session archives it | An agent does not know whether you or a review will ask for more |
| After a restart, the executor first looks for a container with the number of the action that is Waiting | That agent already has the message, so it must not be sent again |
| A container is created first and started in a second step | A start that Podman finishes late can still be prevented |
| A container is started at most once. If Podman does not answer a start, the executor looks at the container. If it has run, its agent has the message. If not, it is removed, and a new one is created | Podman can start a stopped container again, and its agent would get the message a second time |
| Only a create or a start that Podman refuses can end the tries of a start, a reply, or a resume | Your message would otherwise be dropped because Podman was away, or although the agent already has it |
| A reply to a question names that question, and the question is open until the next action of its session is saved | A second tab could otherwise answer the same question again, or answer a new one by mistake |
| Before it creates or starts a container, the executor checks that the same action is still Waiting | You may have cancelled while Podman was away, and the agent must not get the message after that |
| In a run, the next agent that can write starts only when the container of the previous one has stopped | Two agents could otherwise change the same files at the same time |
| Every call of the executor to Podman has a time limit. Reading the log of an agent has none, and happens outside the executor | A call that never answers would stop the executor forever |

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
3. Of all saved actions of a session, at most one is Waiting.
4. While no action of a session is Waiting, the session state matches the latest saved action.
5. A session with a start, a reply, or a resume that is Waiting is Working.
6. If a run is over, each of its sessions got an archive.
7. If a run is not over, none of its sessions got an archive.
8. Two sessions never use the same folder with project files, unless it is the folder of the run that both belong to.
9. Every session of a run uses the folder of that run, unless it is a review that changes files.
10. A review that changes files never uses the folder of its run.
11. At most one running container can write to such a folder.

At every call to Podman:

12. The message of one saved action is given to an agent at most once.
13. If a session already has a conversation, each new container continues that conversation.
14. Each new container of a session gets the same folder with project files as the one before.
15. The system never waits for two calls at the same time that change the containers of one session.
16. The system stops the current container of a Working session only while an action of that session is Waiting.
17. The system changes only containers with its own label.
18. The executor creates or starts a container only for an action that was still Waiting when it looked just before the call.

At every change of a session or an action:

19. An action that is no longer Waiting does not change.
20. An archived session and its history do not change.
21. A start, a reply, or a resume is Carried out only if a container of its session was started with its message.
22. A report is saved only while its session is Working.
23. A report is saved only about the current container of its session.
24. A report is saved only about a container that was started.
25. The system makes an agent go on by itself only if the latest saved action of the session is a pause for a limit.
26. An action is never Given up because Podman does not answer.
27. An action is never Given up after an agent got its message.
28. A reply to a question is saved only while that question is open.
29. A session is archived only by the one who started it.
30. The system never deletes or overwrites the files or the conversation of a session that is not archived, except messages that are more than 90 days old.

At every refused action:

31. A cancel of a Working or Paused session that is not archived is refused only if a cancel or an archive is Waiting.
32. An archive from the one who started the session is refused only if the session already got one.
33. A reply to a session that is not Working is refused only if the session is archived, an action is Waiting, the message is too large, or the reply is to a question that is closed.

When Podman and the database answer again and the executors have finished, while agents may still work:

34. No saved action is Waiting.
35. Every saved archive is Carried out.
36. Every saved cancel is Carried out, or Replaced by an archive.
37. Every session that is Working has a running container.

### How they are checked

One property test runs the real code with a real database, a fake Podman, and a fake agent. It does random actions in a random order, lets calls fail or answer late, and restarts the system in between. The fake Podman writes down every call, with the message, the conversation that the container was told to continue, its folder, and whether it can write there. After every step the test checks 1 to 33. At the end it stops the failures, lets the executors finish, and checks 34 to 37. For that it keeps its own list of the actions that were saved, so it also notices one that is missing.

What "matches" means in 4 is in the table [Session state after each action](#session-state-after-each-action). The table describes behavior, so each of its rows also has a test of its own. Other tests do not repeat the checks of the guarantees. When the property test fails, it prints a short list of steps that breaks a guarantee.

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
- If you cancel while a container is just starting, the agent may still get the message and work until it is stopped.
- A session that nobody archives keeps its files. There is no reminder yet.
- An agent that failed before its conversation began has nothing to go on with, so the next message fails too.
- Containers may still run for a while after a cancel is accepted, as long as Podman does not answer. The session shows this.
- The model covers one session with at most two starts. It leaves out the preparation of the clone, the network, attachments, and a container that somebody removes by hand. It assumes that no agent starts and also ends in the moment between the look at a container that has not run and its removal.

## Acceptance criteria

- A cancel sent while a session starts, while Podman does not answer, and just before the system stops ends the session as cancelled each time
- The page shows that a session is being cancelled until its container has stopped
- A cancel wins when the agent finishes at the same moment
- A reply that is cancelled while Podman does not answer never reaches the agent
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
- An action sent to an archived session is refused and changes nothing
- A change that is not committed is still there after a reply, a pause, a cancel, and a restart
- The property test checks all guarantees
- No code outside the executor starts, stops, or removes a container of a session

## Sources

- **[Model of this design](../../backend/models/session_action_model.py).** It tries every order in which the actions and the executor can take their steps, with failures and restarts. It found no broken guarantee, the largest search with about 3 million states. Without any one of its 20 protections it finds the guarantee broken that this one protects. It shows that the design holds, not that the code will follow it, so the code needs tests of its own.
- **[T3 Code](https://github.com/pingdotgg/t3code).** It saves a command together with everything that has to follow from it, and carries that out afterwards, so a restart loses nothing. The saved action follows the same idea.
