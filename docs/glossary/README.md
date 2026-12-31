# Glossary

One name for each concept, used in the interface, the code and the documents. A definition says what a word means, in at most two sentences. How it works and which rules apply is written elsewhere.

## Agents and their work

| Term | Meaning |
|---|---|
| **Agent** | An AI program that works on its own, such as Claude Code or Codex. |
| **Provider** | The company or tool an agent comes from: Claude, Codex or Antigravity. |
| **Session** | The work of one agent in one conversation, from its first message to its end. Each step of a run is a session too. |
| **Action** | What should happen to a session, such as a start, a reply or a cancel. |
| **Message** | The text an agent gets. |
| **Sessions page** | The page with the sessions you work with directly, outside any run. It also shows those started outside Nightdokk. |
| **Run** | The work on one task, from your words to the merge, on one branch. It consists of several sessions. |
| **Step** | One agent's part of a run. |
| **Coordinator** | The agent that leads one run and answers for its result. |
| **Work agent** | An agent that changes the code in the stage Work, in the role of Reproduce, Implement or Refactor. |
| **Review agent** | An agent that examines the change in the stage Agent review, such as one that looks for security problems. |
| **Manager** | An agent you talk to about one page or one direction of work, not about a single run. |
| **Orchestrator profile** | The saved settings of a run: its agents with their models and skills, its review steps, and its limits. |
| **Skill** | Written instructions an agent follows for one kind of work. |

## Where a run is

| Term | Meaning |
|---|---|
| **Stage** | The part of the way a run is in: Work, Checks, Agent review or Review. |
| **Work** | The stage in which work agents change the code. |
| **Checks** | The stage in which Nightdokk waits until the pull request is ready to be reviewed. |
| **CI** | The automatic checks a project has on GitHub. |
| **Agent review** | The stage in which review agents examine the change. |
| **Review** | The stage in which you decide. |
| **Gate** | A condition in code that a run must meet to go on, and that no agent can skip. |
| **State** | How things are with a run, a session or an action now, such as working or failed for a session, and waiting for an action. |
| **Reason** | Why a run needs you, such as a question, a sign-in or a limit. |
| **Request** | A run that needs you. |
| **Ready for review** | A run whose pull request waits only for your decision. On a board, **Ready** means a task that can start. |
| **Loop** | One return of a run to Work, with its reason. |
| **Round** | One pass of a run through the work. The first pass is round 1, and each loop starts another. |
| **Decision** | A choice the coordinator made, with its reason. |
| **Proof** | What lets you see for yourself that a statement about the work is true. For example, a picture before and after, the cases a test or a design model tried, a measurement, or a page you can open and try. |

## Planning

| Term | Meaning |
|---|---|
| **Project** | A repository that Nightdokk works with. |
| **Design** | A text that says what will be built, why, and what must always hold. |
| **Mention** | The ID of a design in the text of a ticket or of another design. It changes no plan and no status. |
| **Guarantee** | One statement that must be true at any moment. |
| **Plan** | What one run will do, when it is done, and what is out of scope. |
| **Board** | A set of tasks with one goal. |
| **Story** | A larger piece of work on a board that is split into tasks. |
| **Task** | One piece of work for you or an agent. |
| **Key** | The short name of a board, story, task or issue, such as `GC-123`. |
| **Priority** | How urgent a task or an issue is, from P0, the highest, to P4. |
| **Inbox item** | Something written down quickly and not sorted yet. |

## Learning from the work

| Term | Meaning |
|---|---|
| **Issue** | A problem in a run, found by an agent, a check or you. |
| **Tag** | A label on runs and issues. |
| **Experiment** | A dated change to how agents work, made to see whether it helps. |
| **Blind test** | A comparison of several setups on one task in which you judge the results without knowing whose they are. |
| **Vault** | Your folder of notes in Obsidian. |
| **Note** | A Markdown file in the vault. |
| **Project docs** | The Markdown documentation in a project's own repository. |

## Inside Nightdokk

| Term | Meaning |
|---|---|
| **Container** | The closed environment in which one agent runs, apart from your computer. |
| **Executor** | The part of Nightdokk's code that carries out the actions on a session. It is not an agent. |
| **Podman** | The program that runs the containers. |
| **Clone** | The copy of a repository in which the agents of a run or a session work. |
| **Model** | The AI behind an agent, such as Opus. A **design model** is a different thing: a small program that tries every order of a design's steps. |
