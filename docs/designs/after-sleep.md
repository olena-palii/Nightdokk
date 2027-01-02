# Agents continue after the computer sleeps

Approved on 2026-12-31 and built. How it works is in the [specification](../../SPEC.md), under "When an agent cannot reach its AI".

## Goal

When the computer wakes up, or the internet comes back, agents that lost their connection continue by themselves.

## Why

Agents run on your computer, so sleep cuts their connection to the AI. Today an agent can fail when the connection does not return quickly. A failed session cannot be continued today.

**Decision:** approved

## Design

### Waiting for connection

![A session that waits for the connection](after-sleep/waiting.png)

*Added: the status **Waiting for connection**.*

An agent that cannot reach its AI no longer fails. It waits, and this status tells you why it stands still. A press on the row opens the session, as always.

- It works the same for Claude, Codex and Antigravity.
- It applies to sessions and to the agents of runs.
- You do not have to do anything, but you can cancel the agent.

**Decision:** approved

### Continuing by itself

When the connection is back, the agent continues the same conversation, with the files as it left them. You press nothing.

- It waits as long as needed, so a night or a weekend ends nothing.
- If its answer was cut off, it writes that answer again.
- An agent paused by a usage limit also continues only once there is a connection.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| A sleeping Mac wakes briefly many times a night. Agents could start and lose an answer each time, and spend tokens | A waiting agent continues only after the connection has held for one minute |
| The AI stays unreachable for another reason, such as a firewall, and the agent waits for days | The status shows it in the list, and you can cancel the agent |

**Decision:** approved

## Limitations

- Agents do not work while the computer sleeps. They only continue afterwards.
- A program the agent left running, such as a test server, may stop.
- A restart of the computer is not covered. A session may still fail then.
- Errors that the AI service itself reports are handled as today.

**Decision:** approved
