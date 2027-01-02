# When a limit ends, another AI goes on

Status: approved on 2027-01-01. Built in the prototype, without the helper agents of the lead, not yet in the product (`model-fallback` in the [roadmap](../roadmap.md)).

## Goal

A run does not stand still because the limit of one AI is used up while another still has some.

## Why

A profile can use Claude for the code and Codex for the review. When one limit ends, the whole run waits, sometimes for days. With several profiles you would have to switch by hand.

## Words

- **Profile:** the saved settings of a run, with an agent for each job.
- **Limit:** how much of an AI you may use in 5 hours and in a week.
- **Reset:** the moment when a limit is full again.
- **Fallback:** the second model, which works when the first has no limit left.

## Design

### Where you choose it

![The settings of one agent with a second row for the fallback](fallback-model/edit.png)

*Added: the row **Fallback**. Agent now has a row of its own, because agent and skills stay the same for both models.*

- You find it behind **Edit** of each agent of a run.
- The helper agents of the lead have it too. The lead and managers do not.
- It starts with **None, wait**. You add it only where you want it.
- The list offers only models of another company, because their limit is usually separate.

### Agents of Agent review

Each review agent gets its own block with **Edit**, as the agents in Work have. Behind it are its fallback, its statistics, and how long it may work.

The order of the reviews and the switch for each stay in the overview.

### When the fallback works

| The next reset of the first model | What happens |
| --- | --- |
| In 30 minutes or less | The agent waits, keeps its conversation and goes on |
| Later | The fallback takes over at once |
| Later, and the fallback has no limit either | The run waits for the one that is full first |

If the time is unknown, the fallback takes over. You can change the 30 minutes in Settings, Run limits. The next step tries its first model again.

The run says what it waits for, or that a fallback works. Waiting does not count as working time.

### When the limit ends in the middle of a step

The same rule counts. The fallback keeps the files that are already changed, but not the conversation. It starts the step again and reads what was done. It also reads the plan and the findings of the run.

A review starts from the beginning, because half a review is worth nothing.

### Statistics

Nothing changes on the pages. A run counts for its profile, also if a fallback worked, because its steps, agents and skills are the same.

Where you can choose a model, each step counts for the model that really did it.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The fallback writes worse code | The same checks and reviews follow. You see on the run that a fallback worked |
| One AI writes the code and then reviews it as the fallback | It is always another agent, without the conversation. The run shows it |

## Limitations

- Nightdokk must first learn to recognise a used-up limit of Antigravity ([`antigravity-signals`](../roadmap.md)). Antigravity does report it: T3 Code reads the error from the session database of Antigravity, not from the answer on the command line. This was not tried with a real account.
