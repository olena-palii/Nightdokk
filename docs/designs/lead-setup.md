# Lead setup

Status: approved on 2027-01-01, the Picture maker and the rule for helper agents on 2027-01-02. The page is built in the prototype, not in the product (`lead-setup` in the [roadmap](../roadmap.md)). The settings of both designs it names are on it.

## Goal

You choose how the lead of each project works: its AI, its skills, its helper agents and what it may decide.

## Why

Projects need different leads. For a game, another AI with other skills may be better than for a web page.

## Words

- **Project lead:** the manager that you talk with about a whole project.
- **Board manager:** the manager that leads the tasks of one board.
- **Helper agent:** an agent that the lead or a manager calls for one job. It reports back to them.

## Design

### The page

![The page Lead setup](lead-setup/setup.png)

*Added: this page. A new button **Setup** on Home opens it.*

It is built like **Agent setup**. What the lead may decide stands below its skills.

- **Who approves designs** has a [design of its own](design-approval.md).
- **Who starts rollbacks** is explained in the design of [Project history](project-history.md).

### Profiles

The settings are saved as a profile, as with managers. Each project chooses one, such as Coding or Game development.

A change counts at once, for every project that uses the profile. To change only one project, you save the settings as a new profile.

### Helper agents

| Helper agent | What it does |
| --- | --- |
| Design reviewer | Looks for gaps and unclear places in a design |
| Researcher | Searches the internet, reads how other products do it, and compares |
| Bug investigator | Finds which change broke something |
| Picture maker | Makes the pictures for a design: changes the page in its own copy, takes the picture and marks what is new |

The lead gives a helper one job, in an isolated container with its own project copy. The helper returns a report and, if needed, files. Then container and copy are thrown away, so its changes never reach the project.

- Helpers differ only in their skill and their model.
- The Picture maker uses the project's script, which starts the program with made-up data.
- Without a script, it draws a simple page in the look of the project.
- The lead looks at its pictures before you see them.
- **Add helper agent** takes any agent from Agents & Skills.
- Each can have a fallback model, because it starts fresh for every job.
- You can switch off each one except the design reviewer.
- Board managers call the same helper agents.

### When you change the model of the lead

| You choose | What happens in the chat |
| --- | --- |
| Another model of the same company | The conversation goes on with your next message |
| Another company, such as Codex after Claude | A new conversation starts in the same chat |

AI companies cannot open each other's conversations. So the new lead first reads its notes, the designs, the tasks and your last messages. You still see the old messages above.

The page asks you before it changes the company. The same counts for managers.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A new lead misses something that was only said in the chat | The lead writes every decision into its notes at once, not at the end |
