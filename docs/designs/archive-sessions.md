# Archive sessions

Status: approved

## Goal

You archive a session that you no longer need. It leaves the list of active sessions and is closed for good, but you can still read it for a time.

## Why

Every session stays in the active list, so finished ones hide those you still work with. A session can always take another message, so only you know when it is no longer needed.

**Decision:** approved

## Words

- **Session:** your conversation with one agent, together with its work.
- **Files of a session:** its own copy of the project, and what the agent saved, such as screenshots and reports.

## Design

### Archive button

![Archive button in an open session](archive-sessions/archive-button.png)

*Added: **Archive**.*

You put away a session here when you are done with it. A press opens the [confirmation](#confirmation).

- Every session in which you talk to an agent directly has it, in any state.
- Only you can archive such a session. Its agent cannot.

**Decision:** approved

### Confirmation

![Confirmation before a session is archived](archive-sessions/confirmation.png)

*Added: the dialog **Archive session?***

It asks first, because archiving cannot be undone, and says only that. **Archive session** archives it, and **Keep session** changes nothing.

Two warnings appear only when they are true:

- The agent is working and will be stopped.
- Changes that are not committed will be [deleted](#files-after-archiving).

To save those changes, keep the session and ask the agent to commit them.

**Decision:** approved

### Archived tab

![Archived tab of the Sessions page](archive-sessions/archived-tab.png)

*Added: the tab **Archived**.*

Archived sessions stand here, so that Active shows only those you may still need. A press on the tab opens the list, grouped by day with the newest first.

**Decision:** approved

### Archived session

![An archived session](archive-sessions/archived-session.png)

*Changed: **Archived · Read-only conversation** stands where you wrote messages.*

You can open an archived session and read it, but nothing brings it back. To go on with its topic, start a new session.

- It keeps its last state, such as Done.
- If it was Working, it becomes [Cancelled](#archiving-while-the-agent-works).
- A paused session no longer resumes by itself.
- A question from the agent stays unanswered.

**Decision:** approved

### Archiving while the agent works

```mermaid
flowchart TD
    A["You confirm the archive"] --> B["The agent is being stopped.<br/>The session is still in Active"]
    B --> C["The agent has stopped.<br/>The session is Cancelled and in Archived"]
```

*Added: the agent is stopped first, and then the session is archived.*

Stopping may take a moment. Until then the session shows that it is being archived, and takes no messages.

- The archive cannot be taken back, also not while the agent is being stopped.
- If the computer restarts meanwhile, the archive is still carried out.

**Decision:** approved

### Files after archiving

Archiving itself deletes nothing. The daily cleanup later deletes the files of the session, so that old sessions do not fill the disk.

| Files | Deleted after the archive |
| --- | --- |
| The session's copy of the project, with changes that are not committed | After 7 days |
| What the agent saved, such as screenshots and reports | After 30 days |

Commits are not lost: the copy is deleted only after they are saved in your project. The sessions of a run share one copy, so its 7 days count from the session that was archived last.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| You archive a session by mistake and cannot write to it again | The confirmation says that you cannot undo it. You can read the old session and start a new one |
| Work that was not committed is deleted with the files | The confirmation warns you, and the copy of the project stays for 7 more days |

**Decision:** approved

## Limitations

- You archive one session at a time.
- Nothing is archived by itself, and nothing reminds you of old sessions.
- Sessions of a run, blind tests and sessions started elsewhere have no Archive button.
- To close a failed run, cancel it, and its sessions are archived.
- Search looks only in the open tab, Active or Archived.
- You cannot read a session for ever: each message is deleted after 90 days.

**Decision:** approved
