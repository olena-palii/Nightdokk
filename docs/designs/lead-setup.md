# Lead setup

Status: replaced on 2027-01-02 by [Setup of a project](project-setup.md). The page Lead setup and its profiles are gone. The rules for helper agents and for the model of the lead still count.

## Design

### Helper agents

| Helper agent | What it does |
| --- | --- |
| Design reviewer | Looks for gaps and unclear places in a design |
| Researcher | Searches the internet, reads how other products do it, and compares |
| Bug investigator | Finds which change broke something |
| Picture maker | Makes the pictures for a design: changes the page in its own copy, takes the picture and marks what is new |

The lead gives a helper one job, in an isolated container with its own project copy. The helper returns a report and, if needed, files. Then container and copy are thrown away, so its changes never reach the project.

- Helpers differ only in their skill, their model and their effort.
- The Picture maker uses the project's script, which starts the program with made-up data.
- Without a script, it draws a simple page in the look of the project.
- The lead looks at its pictures before you see them.
- **Add helper agent** takes any agent from Agents & Skills.
- Each uses the **Default** model of the Lead block, or a model of its own ([Models](models.md)).
- You can switch off each one except the design reviewer.
- Board managers call the same helper agents.

### The model of the lead

The lead has no model of its own. It uses the default of the Lead block in **Settings, Models**, and its setup keeps only **Effort**. The same counts for the managers of boards. [Models](models.md) says what happens to a conversation when the model changes. Nothing asks first.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A new lead misses something that was only said in the chat | The lead writes every decision into its notes at once, not at the end |
