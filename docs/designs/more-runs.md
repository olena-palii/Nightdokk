# More runs on one computer

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`runs-at-once`, `memory-wait` and `processor-shares` in the [roadmap](../roadmap.md)).

## Goal

More runs work at once, without overloading the computer. You choose one number, and the system looks after the rest.

## Why

An agent needs little while it thinks and writes. Today only three runs work at once, although the computer could do more.

## Words

- **Server:** a computer on which runs work, such as this one.
- **Queue:** the runs that have not started yet. Each server has its own.
- **CI:** the checks that run on GitHub.

## Design

### When a run starts

![A run that waits for memory](more-runs/memory.png)

_Added: the reason why a run waits._

A run starts when both are true on its server:

- fewer runs work than **Runs at once** allows, a setting of the server
- enough memory is free, about 2 GB

Otherwise it waits in the queue and says why. The first starts first. A run that works already is never stopped for this.

If no run works and memory is still missing after 10 minutes, Home tells you, because another program uses it.

### How agents share the computer

You set nothing here. The computer does it by itself.

| | How it is shared | If there is too little |
| --- | --- | --- |
| Processor | It changes all the time. Who works alone gets all of it, and with others an equal part | All work goes on, only slower |
| Memory | Each agent takes what it needs, at most 4 GB, as today | New runs wait |

So nobody stops an agent when others join. Its tests only take longer.

The system itself, the lead and the managers come first. So you can talk with them and open pages while many runs work.

### Which tests run where

| Tests | Where |
| --- | --- |
| Those of what the agent changed | In its own container, on its own branch, as today |
| All | On CI, after the agent has handed over its work |

How to run the tests of a change stands in the instructions of the project, which every agent reads. The project lead adds it when a project is new.

The pictures for a report are taken by the system, for one run at a time.

## Risks

| What may happen | What we do about it |
| --- | --- |
| Several agents run all tests anyway, and memory runs out | New runs wait. The page of a run shows how much it uses, so we see it |
| The processor is full, and tests fail because they are slow | You lower **Runs at once** |
| A mistake shows only on CI, and costs a round | The agent first runs the tests of what it changed |

## Limitations

- Heavy commands do not wait for each other. We add this only if needed.
- Other programs on the computer can still use up its memory.
- The number 2 GB is an estimate until we have measured real agents.
