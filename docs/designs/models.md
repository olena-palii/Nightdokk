# Models

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`model-fallback` in the [roadmap](../roadmap.md)).

## Goal

You choose the usual models in one place. If you want, work goes on with another one when its limit ends.

## Why

Today each agent has its own model and its own fallback. To use a new model everywhere, you change each agent. One forgotten fallback stops a run.

## Words

- **Default model:** the model of the agents that are set to **Default**.
- **Fallback:** a model that works when the first one cannot.
- **Replacements:** a row of models that can work instead of each other.
- **Effort:** how long a model thinks. Each agent keeps its own.

## Design

### Three default models

![The tab Models at the start](models/start.png)

*Added: the tab **Models** in Settings. At the start Nightdokk has set one model in each block.*

| Block | Who uses it |
| --- | --- |
| Runs | Run agents and review agents |
| Managers | The managers of boards |
| Lead | The lead and its helper agents |

The lead and the managers have no model of their own any more. They always use the one set here, and their setup keeps only **Effort**. With **+** you can add fallbacks, in the order in which they are tried.

### Another default for a project

![A project with its own model for runs](models/project.png)

*Added: the row of a project, in the same block as the general default.*

With **Add project** you choose a project and its models, only for this block. All other projects use the row **All projects**.

### Default instead of a model

![The choice Default in the list of models](models/choice.png)

*Added: **Default** as the first choice. In brackets stands what it is now.*

Helper agents, run agents and review agents can have **Default** or a model of their own. New ones start with **Default**. The effort stays beside it.

When you change the default model:

- Runs use it from their next step.
- The lead and managers use it from their next message.
- A blind test keeps the models that it started with.

### Replacements

![Three rows of replacements](models/rows.png)

*Added: **Replacements** with the button **Add row**. It is optional.*

They are common rules for all agents with a model of their own. Put models of similar strength in one row. You can drag the rows, and the models inside a row.

![The same tab on a phone](models/phone.png)

*On a phone the models of a row go on in the next line.*

### When a model cannot work

```mermaid
flowchart TD
  A["The model of the agent cannot work"] --> D["First row of replacements that has it"]
  D -- "One can work" --> E["The first such model of the row"]
  D -- "No row, or none can" --> F["First model of its default that can work"]
  F -- "None can" --> H["Wait for the first limit"]
```

*Replacements come first, then the default of its block and project.*

An agent on **Default** goes straight to the fallbacks. The effort stays the same, or the nearest that the new model has.

If the limit is full again in 30 minutes or less, the agent waits. The next step tries the first model again. The run says who works instead, and why.

### The lead and managers

They can switch too, when a limit ends or when you change the default. With a model of the same company, the conversation goes on.

With another company, a new conversation starts in the same chat. Before the new AI answers, it reads the notes, the plan and your last messages.

After a limit it stays until this conversation ends, so they do not switch back and forth.

## Risks

| What may happen | What we do about it |
| --- | --- |
| No fallback is set, and a limit ends at night | The work waits. Home says so and offers **Add a fallback** |
| With **Default** for the whole run, one AI writes the code and reviews it | If you have a second company, Settings offers it for the review agents |
| The new lead misses a detail of your conversation | The whole conversation stays readable, and it can look there |

## Limitations

- The row **Fallback** of each agent goes away.
- All managers of a project use the same model.
- In a blind test nobody takes over. It waits.
- Nightdokk must first tell the limit of one model from that of the company.
- A used-up limit of Antigravity is not recognised yet.
