# Nightdokk roadmap

> What comes next, in small features: what each one needs, and what can be built at the same time.
> Remove a feature once it is built, and describe the result in `SPEC.md`.
> How it looks is defined by the UI prototype (`npm run prototype`) and its component gallery (`npm run gallery`), not by this document.
> `SPEC.md` stays the source of truth for architecture.

## 1. What the app becomes

One calm browser workspace for everything that happens around CLI agents:

| Area | Question it answers |
|---|---|
| **Attention** (Requests · Ready) | What needs me right now? |
| **Agents** (Runs · Sessions) | What is running, in which stage, what did it use, and how often was it sent back? |
| **Report** (full page of a run) | Is this work good enough to merge, and what proves it? |
| **Boards** | Which stories are moving, and which task is mine or an agent's? |
| **Projects** | Which repositories do I work in? |
| **Notes** | What have I learned (Obsidian vault)? |
| **Statistics** (Overview · Profiles · Agents & Skills · Reviews · Compare) | Where do time and tokens go, and which setup works better? |
| **Project history** | What happened in each project, and which change do I take out of Nightdokk? |
| **Experiments** | Did a change to how agents work help? |
| **Stages and Blind test** | How do individual agents and runs compare on the same tasks? |
| **Issues** (Issues · Prevention) | Which failures repeat, and did an experiment stop them? |
| **Agents & Skills** | Which instructions do agents follow, and which version works better? |
| **Settings** | Themes, sounds, vault, nodes. |

**State today.** The prototype covers every area with mocked data. The product UI has the prototype's layout and Shift log design, and a Settings page; features move to it from the prototype one at a time. The backend knows sessions, workflow runs, usage, tags, and artifacts; it does not know stages, plans, pull requests, boards, issues, experiments, or notes. A workflow run does one task, runs the checks and waits for your approval; the features under [Stages](#stages) add the rest of its way.

## 2. Rules of the concepts

What each word means is in the [glossary](./glossary/README.md). This is what applies to them.

- **Project:** it has a marker color and a worktrees root.
- **Run:** every run has one run agent and the review steps that fit its change. Nightdokk starts no single agent: for that you use the provider's own app.
- **Stage:** the order is **Work → Checks → Agent review → Review**. A run can go back to Work from any later stage.
  - **Work:** one run agent does the whole task. It has the skills `reproduce`, `implement` and `refactor`, and uses what the task needs.
  - **Checks:** Nightdokk waits, with no agent, until the run's pull request has green CI, no merge conflict, and no unresolved comment. The threads of Agent review do not count here, because the next gate answers for them. Nightdokk runs no tests on your machine, because it could not carry them for many agents at once.
  - **Agent review:** the profile sets the review steps, each an agent with its own skills and limits: a review of the diff, a security audit, mutation testing. The steps that fit the change run at the same time. They report and never edit.
- **Gate:** Checks always follow Work. Agent review starts only after Checks pass. Review opens only when, for the run's current commit, the checks are green, the agent review has run or no step fitted, every issue has a decision, and every issue decided as fix now is fixed. A new commit cancels the checks and the agent review.
- **Run agent:** it asks what it cannot find out, writes a short plan, changes the code, decides about each finding, writes the report, and reads your feedback. It is also the run's chat.
- **Decision:** the run agent records a change of the plan, what happens to an issue, and a question to you.
- **Run profile:** it holds the run agent, the review steps in their order, and the limits, each agent with its provider, model, effort, and skills. You pick one when you start or delegate a task.
- **State:** queued, working, needs you, resumes by itself, paused by you, failed, done, cancelled.
- **Reason:** question, permission, sign-in, rate limit, cost or token limit, time limit, round limit, stalled, blocked.
- **Loop and round:** a gate or your feedback causes a loop. A run has `loops + 1` rounds and a maximum.
- **Priority:** tasks and issues share one scale. A task may have none. Only P0 is shown in a bright colour.
- **Proof:** a stage leaves behind the command that reproduced the bug, what was checked, not checked, and skipped.
- **Plan:** it belongs to the run, and the card of its task links to it. The run agent writes it with you in the chat of the run, and you approve it before the work starts. It has versions: the first is kept, and only the run agent changes it, with a reason.
- **Board, story, and task:** a board is an epic. A task may be in one story or in none. A story opens like a task, with its own description, files, comments, and relations, and shows how many of its tasks are done. A task is driven by you or by an agent. An agent's task has no column of its own; it follows the run.
- **Key:** it is the project's prefix and a number. Boards, stories, and tasks of one project share one sequence, and a number is never reused.
- **Issue:** it can come from a review step, a failed check, your feedback, or the run agent. It keeps where it came from, the step that found it, a priority, tags, a decision (fix now, out of plan, not a problem, duplicate, deferred, needs you) with its reason, whether it was useful, and, if known, why the process let it happen. An issue decided as fix now is fixed once the run agent names the commit that fixes it. An issue without a decision, or one that still has to be fixed, keeps Review closed.
- **Experiment:** it names the issue tags it should reduce.
- **Manager:** there is one for each of these pages: Boards, Runs, Notes, Experiments, Prevention. It is the same chat everywhere: the page gives it its context, and a role in Agents & Skills says what it is for, what it does, what only after you confirm, and what never. It merges only finished work that you let it approve (`manager-approval`). The Boards manager matters most, because it prepares the tasks. A run is the work of its run agent, not of a manager.
- **Note:** you have one vault, and notes are kept for good. Nightdokk adds no status: it shows the note's YAML properties as written. The vault has three folders: `Dictionary` (professional terms), `Discovery` (things found outside, with a summary and what to try), and `Notes` (your own conclusions).
- **Project docs:** `README.md` and `docs/` are shown read only from the project's repository and never copied into the vault.

## 3. Principles

1. **Calm by default.** One design, light or dark, is shared across projects. Each project can have a marker color.
2. **Colour means "look here".** Bright colour is for what needs you, is ready, or failed. Running work stays quiet.
3. **Derived, not stored twice.** Stage boxes, board columns, and counters are computed from the run, so they cannot disagree.
4. **Show only what is known.** No invented prices, percentages, or states. Say "tokens only", "unavailable", "removed", or "cut off" instead.
5. **Projects are a filter first.** The header filters every page by one project or all of them.
6. **Panel to monitor, page to review.** Both use the same sections.
7. **You decide.** Approving a plan is always your action, and so is approving a design unless you let the lead approve designs. So is merging, unless you let the manager of the work approve it, and only you can let it (`manager-approval`).
8. **Every feature has its own folder,** and every shared component and state can be seen in the gallery.
9. **Gates are code.** What a run may not skip is checked by the Control Plane from facts about the current commit, never asked of an agent in a prompt.

## 4. Plan

One row is one feature, small enough for one pull request, with a result you can see. It goes all the way through: data, API, and screen. There are no feature flags: an unfinished page stays out of the navigation, and only real choices, such as sounds, are settings. The technical steps under Foundations are the exception.

- **Needs** lists what must be merged first. Everything else can be built at the same time.
- **Touches** names shared code from the table below. Two features that touch the same code get in each other's way even when neither needs the other, so build them one after another.
- **Milestone** says when a feature is needed, and the [phases](#phases) below say in which order the work goes. `mvp` is phases 0 to 3: the shortest way to give Nightdokk a task on its own repository in your words and get back a checked, reviewed, and merged pull request, with one run agent, gates in code, your own profile, and run limits. `next` is phases 4 to 7, plus features that belong to no phase and can be taken at any time: they add what a run shows, requests and pause, the boards with their manager, and the Sessions tab. `later` is notes and the rest. Build milestones in this order. A feature never needs one from a later milestone, and `npm run roadmap` reports it if it does; it does not check phases, so keep the table below in line by hand.
- Inside a wave, the list starts with the feature that most others wait for. When several features are free, take the first.
- Write down when a feature is done [before starting it](#done-when). Split it if that takes more than a few lines.
- When a feature is built, delete its row, its **Done when** row, and its name from every **Needs**, then run `npm run roadmap`. It rewrites the waves and diagrams, and reports unknown names and circular dependencies.

| Touches | Code |
|---|---|
| `api` | `frontend/src/api/` |
| `shell` | Navigation, header, and settings |
| `runs-ui` | `features/agents/`, `features/run-chat/`, `features/chat-artifacts/`, `features/agent-identity/` |
| `report-ui` | `features/run-report/`, `features/full-page-review/` |
| `boards-ui` | `features/boards/` and the `features/board-*/` folders, `features/task-card/` |
| `library-ui` | `features/library/` |
| `lab-ui` | `features/issues/`, `features/experiments/`, `features/experiment-form/`, `features/prevention-report/` |
| `sessions` | `app/sessions.py`, `core/state_machine.py` |
| `runner` | `app/orchestrator_runner.py`, `core/orchestrator.py` |
| `providers` | `adapters/providers/`, `adapters/agent_files/` |
| `sandbox` | `adapters/podman*.py`, `containers/` |
| `git` | `adapters/vcs.py`, `app/branches.py` |

### Phases

The order of work. A phase is finished when its features are built; the next one starts from there. The milestone of every feature in a phase is named, because the milestone is what `npm run roadmap` checks.

| Phase | What it gives you | Features | Milestone |
|---|---|---|---|
| 1. Runs and gates | The Runs page with its list, starting a run with a task in your words, and a run that goes through Work, Checks, Agent review, and Review by rules in code, on a fixed route. Issues, the comments of Agent review on the pull request, limits (rounds, budget, tokens, and their settings), and how much of the machine a container uses come with it | `app-shell`, `runs-list`, `run-details`, `start-run`, `stage-loops`, `pr-create`, `pr-status`, `issues`, `independent-review`, `review-comments`, `round-limit`, `turn-recovery`, `run-budget`, `limit-settings`, `provider-config-lock` | mvp |
| 2. The run agent's run | Every run keeps its plan, and the run agent decides what happens to each issue, with the reason on record. Run profiles and the rules and skills of each agent come with it | `run-plan`, `issue-triage`, `agent-rules`, `orchestrator-profiles` | mvp |
| 3. Results | How a run returns its work: the pull request's problems sent back to Work, the run agent's report, your feedback, and the merge | `pr-problems`, `run-report`, `request-changes`, `merge-run` | mvp |
| 4. Run details | More tabs and information per run: activity, writing to the run agent, proof per stage, the diff, files, the full report page, the ready list, taking a run over, numbers per step, the state of Agent review on GitHub, and what a finished run teaches | `run-activity`, `run-message`, `stage-proof`, `run-diff`, `agent-artifacts`, `run-files`, `report-page`, `ready-list`, `run-takeover`, `step-stats`, `review-status`, `run-retro` | next |
| 5. Requests and pause | Every run that needs you in one list, and pausing runs | `requests-list`, `saved-endings`, `saved-starts`, `run-pause` | next |
| 6. Boards | Boards with stories and tasks, their keys, priorities, and links to runs, starting an agent on a task and planning it in its run. The boards manager, which prepares tasks with you, and last the agents manager come with it. The managers and the lead wake up by themselves. A manager you let approves finished work | `boards`, `many-boards`, `item-keys`, `task-priority`, `task-dependencies`, `roadmap-import`, `task-run-link`, `delegate-task`, `task-planning`, `plan-in-run`, `board-badges`, `manager-boards`, `manager-approval`, `manager-agents`, `small-tasks`, `project-lead`, `home-page`, `wake-by-run`, `wake-by-ticket`, `wake-by-manager`, `wake-by-board`, `wake-by-time`, `wake-after-limit` | next |
| 7. Sessions | The Worktrees tab, renamed Sessions: the sessions of managers, of the agents of runs, and those started outside Nightdokk | `session-mirror` | next |
| 8. Notes | One new Obsidian vault, its notes in Nightdokk, a page of each project's own docs, and the notes manager | `vault-design`, `vault-notes`, `project-docs`, `note-editing`, `note-runs`, `manager-knowledge` | later |

The boards come first, then the Sessions tab, then notes. A coordinator with several run agents (`coordinator`, `workflow-choice`, `run-decisions`, `parallel-work-agents`) and a limit on the size of a change (`change-size`) belong to no phase: they wait until the numbers of real runs show that they are needed and that the machine can carry them. Statistics and experiments come last, once runs have collected data. Features of no phase, such as the checks under Quality and the provider signals, keep their milestone and can be taken whenever their needs are met.

### Waves

A wave is the earliest moment a feature can start, not a deadline. Each milestone has its own waves and counts the earlier milestones as built. The diagrams below show why: an arrow leads to the feature that has to wait, and a dashed shape belongs to another section. A thick border marks an `mvp` feature, and grey text a `later` one.

<!-- generated:waves -->
| Milestone | Wave | Can start | Same code, so one after another |
|---|---|---|---|
| mvp | 1 | `run-plan`, `independent-review`, `agent-rules`, `round-limit`, `run-budget`, `turn-recovery`, `provider-config-lock` | **runner:** `run-plan`, `independent-review`, `round-limit`<br>**sessions:** `agent-rules`, `run-budget`, `turn-recovery`<br>**providers:** `turn-recovery`, `provider-config-lock` |
| mvp | 2 | `issue-triage`, `orchestrator-profiles`, `limit-settings`, `review-comments` | **runner:** `issue-triage`, `orchestrator-profiles`, `limit-settings`, `review-comments`<br>**shell:** `orchestrator-profiles`, `limit-settings` |
| mvp | 3 | `run-report`, `pr-problems` | – |
| mvp | 4 | `merge-run`, `request-changes` | **report-ui:** `merge-run`, `request-changes` |
| next | 1 | `boards`, `run-activity`, `saved-endings`, `agent-artifacts`, `projects-page`, `library`, `run-diff`, `stage-proof`, `speech-to-text`, `requests-list`, `load-test`, `runs-at-once`, `version-rollback`, `correlated-types`, `login-broker`, `project-filter`, `run-retry`, `session-caches`, `run-timeline`, `worktree-cleanup`, `stage-columns`, `step-stats`, `review-status`, `codex-signals`, `antigravity-signals`, `usage-page`, `model-fallback`, `provider-sign-in`, `project-limits`, `processor-shares`, `report-pictures`, `run-retro`, `local-agent-setup`, `mutation-tests`, `context-size`, `golden-scenarios`, `observability`, `auto-continue` | **runs-ui:** `run-activity`, `stage-proof`, `stage-columns`<br>**sessions:** `run-activity`, `saved-endings`, `agent-artifacts`, `load-test`, `run-retry`, `session-caches`, `observability`, `auto-continue`<br>**providers:** `run-activity`, `login-broker`, `codex-signals`, `antigravity-signals`, `model-fallback`, `provider-sign-in`, `context-size`<br>**git:** `run-diff`, `worktree-cleanup`, `review-status`<br>**api:** `speech-to-text`, `correlated-types`<br>**runner:** `runs-at-once`, `model-fallback`, `project-limits`, `report-pictures`<br>**shell:** `runs-at-once`, `version-rollback`, `project-filter`, `usage-page`, `model-fallback`, `provider-sign-in`, `project-limits`<br>**sandbox:** `login-broker`, `processor-shares` |
| next | 2 | `task-run-link`, `small-tasks`, `saved-starts`, `run-files`, `library-versions`, `project-history`, `task-dependencies`, `item-keys`, `task-priority`, `task-details`, `database-access`, `projects-folder`, `chat-export`, `tool-approvals`, `session-mirror`, `memory-wait`, `many-boards`, `issue-task-link`, `migration-rollback` | **boards-ui:** `task-run-link`, `small-tasks`, `task-dependencies`, `item-keys`, `task-priority`, `task-details`, `many-boards`, `issue-task-link`<br>**sessions:** `saved-starts`, `database-access`, `tool-approvals`<br>**runs-ui:** `chat-export`, `tool-approvals`, `session-mirror`<br>**providers:** `tool-approvals`, `session-mirror` |
| next | 3 | `delegate-task`, `report-page`, `run-message`, `change-rollback`, `run-pause`, `ticket-parts`, `board-timeline`, `roadmap-import`, `board-badges`, `issue-keys`, `agent-evals` | **boards-ui:** `delegate-task`, `ticket-parts`, `board-timeline`, `board-badges`<br>**sessions:** `run-message`, `run-pause` |
| next | 4 | `task-planning`, `chat-inputs`, `ready-list`, `run-takeover`, `multi-answer`, `rollback-statistics` | – |
| next | 5 | `manager-boards`, `dictation`, `plan-in-run` | – |
| next | 6 | `project-lead`, `manager-agents`, `manager-approval` | – |
| next | 7 | `wake-by-run`, `home-page` | – |
| next | 8 | `lead-setup`, `wake-by-ticket`, `wake-by-manager`, `wake-by-board`, `wake-by-time`, `wake-after-limit` | **sessions:** `wake-by-ticket`, `wake-by-manager`, `wake-by-board`, `wake-by-time`, `wake-after-limit` |
| next | 9 | `design-approval`, `design-page`, `lead-rollback` | – |
| later | 1 | `experiments`, `vault-design`, `coordinator`, `skill-usage`, `pr-labels`, `signed-changes`, `node-protocol`, `storage-usage`, `remote-access`, `dictation-settings`, `change-size`, `report-choices`, `report-charts`, `read-gateway`, `request-page`, `sounds`, `friction-issues`, `library-editing`, `pr-insights` | **lab-ui:** `experiments`, `friction-issues`<br>**sessions:** `coordinator`, `read-gateway`<br>**shell:** `storage-usage`, `dictation-settings`, `sounds`<br>**report-ui:** `report-choices`, `report-charts`, `request-page` |
| later | 2 | `vault-notes`, `experiment-reports`, `prevention`, `library-stats`, `label-stats`, `workflow-choice`, `run-decisions`, `parallel-work-agents`, `skill-expectations`, `automatic-updates` | **lab-ui:** `experiment-reports`, `prevention`<br>**library-ui:** `library-stats`, `skill-expectations`<br>**runner:** `workflow-choice`, `parallel-work-agents`<br>**runs-ui:** `run-decisions`, `skill-expectations` |
| later | 3 | `prevention-reports`, `issue-discovery`, `project-docs`, `note-editing`, `note-runs`, `manager-experiments`, `manager-knowledge` | **lab-ui:** `prevention-reports`, `manager-experiments` |
| later | 4 | `manager-prevention` | – |
<!-- /generated -->

### MVP

Every `mvp` feature and what it waits for, by section.

<!-- generated:mvp -->
```mermaid
flowchart LR
  subgraph s0["Foundations"]
    provider-config-lock["provider-config-lock"]
  end
  subgraph s1["Stages"]
    round-limit["round-limit"]
    independent-review["independent-review"]
    review-comments["review-comments"]
    orchestrator-profiles["orchestrator-profiles"]
    run-plan["run-plan"]
    issue-triage["issue-triage"]
  end
  subgraph s2["Limits and pause"]
    turn-recovery["turn-recovery"]
    run-budget["run-budget"]
    limit-settings["limit-settings"]
  end
  subgraph s3["Pull request and report"]
    run-report["run-report"]
    merge-run["merge-run"]
    request-changes["request-changes"]
    pr-problems["pr-problems"]
  end
  subgraph s4["Agents and skills"]
    agent-rules["agent-rules"]
  end
  independent-review --> review-comments
  agent-rules --> orchestrator-profiles
  independent-review --> issue-triage
  run-plan --> issue-triage
  round-limit --> limit-settings
  run-budget --> limit-settings
  issue-triage --> run-report
  run-report --> merge-run
  run-report --> request-changes
  review-comments --> pr-problems
```
<!-- /generated -->

### Foundations

`agent-artifacts` fixes the problem listed first in [known issues](./known-issues.md#fix-first).

Build `agent-artifacts` on `adapters/session_files.py`, which owns a session's `/artifacts` folder. It opens a file without following symbolic links and copies the agent's files to the next step. `app/stream_files.py` still writes and archives the log there. Move that into the module too, so that only it knows which files in the folder are Nightdokk's own. The list of agent files then leaves out Nightdokk's own files without a second copy of their names. `app/retention.py` and `features/local_checks/` stay as they are.

`saved-endings` and `saved-starts` are the last two steps of one [design](./designs/session-actions.md), which says why, and what must always hold. One executor (`app/session_executor.py`) already runs every action that changes the containers of a session, and a cancel, the end of an answer and an archive are already saved. Nightdokk works after each step, and all guarantees hold after the last. Its model is `backend/models/session_action_model.py`. Change both first if the design changes.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `agent-artifacts` | Files an agent writes are listed, and browser tests run in CI | next | – | `sessions` |
| `load-test` | A test with 100 fake agents streaming at once shows how far SQLite and one machine go, and what it finds first is fixed, such as opening a connection for every write | next | – | `sessions` |
| `database-access` | How the backend reads and writes the database is reviewed together with the decision whether to move to Postgres. Candidates: SQLAlchemy Core, for typed queries that run on SQLite and Postgres alike, and Atlas, which writes the SQL migrations from a declared schema; check its license first | next | `load-test` | `sessions` |
| `correlated-types` | A session's `paused_limit` follows its state, and a limit window's `remaining_pct` its source, in the generated types too: the backend models both as discriminated unions | next | – | `api` |
| `node-protocol` | The protocol between Nightdokk and a remote node is written down and tested from both sides, so the node program can be written in any language | later | – | – |
| `saved-endings` | After an agent ended its answer, failed or was cancelled, its session can go on with your next message until it is archived | next | – | `sessions` |
| `saved-starts` | A new session, a reply, and a resume are saved and answered at once, and the session shows that it is starting, or why it could not. A reply waits for Podman instead of being refused, a slow one holds up no other session, and no message reaches an agent twice | next | `saved-endings` | `sessions` |
| `provider-config-lock` | An agent cannot leave settings, hooks, or MCP servers in the state volume of Claude or Codex for later sessions, and cannot read the conversations of other sessions | mvp | – | `sandbox`, `providers` |
| `login-broker` | The provider's login stays outside the container. A broker holds the token, adds it only to the requests the CLI needs, and refreshes it. Which providers allow this is open (decision 14) | next | – | `sandbox`, `providers` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  agent-artifacts["agent-artifacts"]
  load-test["load-test"]
  database-access["database-access"]
  correlated-types["correlated-types"]
  node-protocol["node-protocol"]
  saved-endings["saved-endings"]
  saved-starts["saved-starts"]
  provider-config-lock["provider-config-lock"]
  login-broker["login-broker"]
  load-test --> database-access
  saved-endings --> saved-starts
  class provider-config-lock mvp
  class node-protocol later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Projects and labels

Nightdokk is the home repository: it keeps the skills, agent settings, and rules, and its agents work on any project in `projects/`. That folder is not tracked; each project in it is a clone that syncs with its own remote. The tracked `projects-configs/` holds one checked file per project, Nightdokk included.

Labels are written as `group/value`, like `area/ui` or `feature/boards`. A label comes from the changed files and the project's rules, never by hand, and a project leaves out a group it has no use for. Which agents worked on a run is stored with the run, not in labels.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `projects-folder` | A new project is cloned from its git remote into `projects/`, and its config is created | next | `projects-page` | – |
| `pr-labels` | When a run ends, Nightdokk labels its pull request and keeps the labels as tags of the run | later | – | – |
| `label-stats` | Tokens, rounds, and time per `area`, `feature`, and `lang` | later | `pr-labels` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  projects-page(["projects-page"]):::outside
  projects-folder["projects-folder"]
  pr-labels["pr-labels"]
  label-stats["label-stats"]
  projects-page --> projects-folder
  pr-labels --> label-stats
  class pr-labels,label-stats later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Product shell

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `project-filter` | One filter in the header applies to every page | next | – | `shell` |
| `projects-page` | Add and edit projects, with an icon and colours | next | – | – |
| `chat-inputs` | Every chat input grows with what you write, up to ten lines, then scrolls, in every browser; Enter sends and Shift+Enter starts a new line | next | `run-message` | `shell` |
| `speech-to-text` | The Control Plane turns recorded speech into text on your computer with Whisper (`large-v3-turbo` through `faster-whisper`, on macOS, Linux, and Windows). It expects the language chosen for the managers first, still detects Ukrainian, English, or both, and a hint with the project's words keeps technical terms right. While you speak it recognises the last few seconds every second or two for a preview; when you stop, it recognises the whole recording once more for the final text. If the preview is too heavy for your laptop, a smaller model makes the preview and the large one the final text. The model downloads on first use and is unloaded after a few idle minutes; nothing is installed in containers or sent to a cloud | next | – | `api` |
| `dictation` | Dictate in every chat with an agent or a manager. While you speak, the recognised words appear in grey a second or two behind you, and turn into normal text when you stop. Typing or Enter stops recording and keeps the text, and what you type goes after it; Esc throws away the recording and its grey text; the next dictation goes where the cursor is. Nothing is sent until you send it | next | `speech-to-text`, `run-message`, `chat-inputs` | `shell` |
| `storage-usage` | Settings show how much disk the clones, artifacts, container images, Whisper models, and backups take, and remove old ones on your OK | later | – | `shell` |
| `remote-access` | Reach Nightdokk from outside your home network, for example over Tailscale, only after signing in; on the home network one-time links already work | later | – | `api` |
| `dictation-settings` | Choose the Whisper model and how soon it is unloaded; a Mac with Apple Silicon can use `mlx-whisper` instead, which is faster | later | `dictation` | `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  run-message(["run-message"]):::outside
  project-filter["project-filter"]
  projects-page["projects-page"]
  chat-inputs["chat-inputs"]
  speech-to-text["speech-to-text"]
  dictation["dictation"]
  storage-usage["storage-usage"]
  remote-access["remote-access"]
  dictation-settings["dictation-settings"]
  run-message --> chat-inputs
  speech-to-text --> dictation
  run-message --> dictation
  chat-inputs --> dictation
  dictation --> dictation-settings
  class storage-usage,remote-access,dictation-settings later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Runs

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `run-activity` | Live activity in the chat: each tool call with its state (running, done, failed), what it printed, commands shown as a terminal; how long the agent thought; its own task list; replies as Markdown with copyable, coloured code. Tool calls keep the provider's call id, so a result always finds its call, and a call that loads a skill keeps the skill's name, which outlives the 90 days events are kept | next | – | `runs-ui`, `sessions`, `providers` |
| `run-message` | You, the manager of its board and the project lead write to a run's run agent, which answers in the same chat; each message shows who wrote it, and nobody writes to the review agents. It reads a message after its turn, or at once if you say to interrupt it; what it does in each state is in the design. Files can be dropped, pasted or picked, up to 10 of 20 MB each and 50 MB in total, which raises today's limit of 25 MB in total, and a message that fails to send stays in the box ([design](./designs/run-messages.md)) | next | `run-activity`, `saved-starts` | `sessions` |
| `run-retry` | Run a failed run or step again, such as after a provider error or a crashed container, on the same branch | next | – | `sessions` |
| `run-takeover` | Take a run over, add commits by hand, and give it back to Checks | next | `run-pause`, `independent-review` | `sessions`, `git` |
| `session-caches` | Agents start with the project's toolchain and shared package caches (npm, uv, cargo), so a run does not download everything again | next | – | `sessions` |
| `run-files` | Open and download the files of a run | next | `agent-artifacts` | – |
| `run-diff` | Commits, changed files as a folder tree with lines added and removed, the diff per file, uncommitted changes, and whether the branch reached your repository | next | – | `git` |
| `chat-export` | Download a run's conversation as Markdown, with the commands it ran and its task lists | next | `run-activity` | `runs-ui` |
| `multi-answer` | An agent's question can accept several answers, shown as checkboxes | next | `run-message` | `runs-ui`, `providers` |
| `tool-approvals` | A session Nightdokk started can wait for your permission before a tool call: the chat shows the exact command with Allow and Deny, and a denial can carry a reason | next | `run-activity` | `runs-ui`, `sessions`, `providers` |
| `session-mirror` | The Sessions page also shows the Claude Code sessions started outside Nightdokk, such as in Claude Desktop, read-only, with their activity and a note when one waits for a permission there. Managers can read these sessions, but Nightdokk refuses any action on them: a message, a reply, a pause, or a cancel | next | `run-activity` | `runs-ui`, `providers` |
| `run-timeline` | The main events of a run in order | next | – | – |
| `worktree-cleanup` | Archived runs leave nothing behind: their worktrees and branches are listed and removed on your OK, and one with work that is not merged or pushed, with uncommitted or untracked files, or with another worktree inside it is kept and listed with the reason | next | – | `git` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  saved-starts(["saved-starts"]):::outside
  run-pause(["run-pause"]):::outside
  independent-review(["independent-review"]):::outside
  agent-artifacts(["agent-artifacts"]):::outside
  run-activity["run-activity"]
  run-message["run-message"]
  run-retry["run-retry"]
  run-takeover["run-takeover"]
  session-caches["session-caches"]
  run-files["run-files"]
  run-diff["run-diff"]
  chat-export["chat-export"]
  multi-answer["multi-answer"]
  tool-approvals["tool-approvals"]
  session-mirror["session-mirror"]
  run-timeline["run-timeline"]
  worktree-cleanup["worktree-cleanup"]
  run-activity --> run-message
  saved-starts --> run-message
  run-pause --> run-takeover
  independent-review --> run-takeover
  agent-artifacts --> run-files
  run-activity --> chat-export
  run-message --> multi-answer
  run-activity --> tool-approvals
  run-activity --> session-mirror
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Stages

A run that Agent review sends back twice shows three rounds with reasons, and all its commits are on one branch. A run's route is not written by hand: it follows from the facts of the run. The run waits for your approval, and `POST /api/runs/{id}/approve` is the only way to give it.

One function, `next_move()` in `core/next_move.py`, decides a run's next move: wait, start Work, ask you, finish, or fail. The runner first collects the facts: it checks that the step's container has stopped, fetches the branch, records the commit, and reads the verdict of the checks. The function then decides from those facts alone and calls nothing outside `core/`. The runner carries the decision out. A decision to start Work again names its reason, such as failed checks on a commit, and the runner reads the log and writes the prompt after that. The limit on how many runs work at once stays in `core/run_capacity.py`, because it depends on all runs and not on one.

Agent review is built in this order, and each feature works without the ones after it:

1. `independent-review` runs the review steps and stores what they find as issues. This is enough for a review inside Nightdokk.
2. `review-comments` shows those issues on GitHub as threads on the pull request, with replies and a summary.
3. `issue-triage` lets the run agent decide the issues. Until then you decide them.
4. `step-stats` shows which review step is useful and what it costs, and `review-status` shows the state of the review among the checks of the pull request.

Agents only return a result: a review step its findings, the run agent its decisions. Nightdokk creates the issues, changes their state, and writes to GitHub, so nothing depends on an agent remembering to do it.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `stage-columns` | Compare runs on the Runs page: a thin bar of the four stages under the current one, rounds used with how the last one ended, and cost with time in one column. The API returns only tokens, so it has to return the money too | next | – | `runs-ui` |
| `round-limit` | After the maximum number of rounds the run stops and asks you. Each review step also has limits of its own, set in the profile: how many times it runs in one run, its time, and its tokens | mvp | – | `runner` |
| `stage-proof` | What each stage left as evidence | next | – | `runs-ui` |
| `independent-review` | Agent review: the review steps that fit run at the same time, each a separate agent that reads the change and returns a verdict: no problems, or a list of findings. Nightdokk checks the verdict and logs every finding as an issue. A step that changes files, such as mutation testing, works on its own copy of the clone. A step can be limited to areas, such as `ui`, and to sizes of the change, such as `size/s`: it fits only when the run's changes match, so a cheaper review agent can take the small changes. The computer's limit decides how many run at once, and the order you set says which go first. Their findings go back together as one round. If no step fits, the run goes on without a review and says so | mvp | – | `runner` |
| `review-comments` | Every issue that Agent review finds is a thread on the pull request, at the line it is about. When the issue is fixed, or decided in a way that needs no fix, Nightdokk replies with the result and resolves the thread. When the review passes, one comment sums up all its rounds and lists what was not fixed and why | mvp | `independent-review` | `runner`, `git` |
| `workflow-choice` | The coordinator chooses the route through Work: whether Reproduce is needed, when to refactor, and which run agent gets what. Each choice is recorded with its reason, and a profile can require or forbid a run agent. A coordinator comes back only if statistics shows that large tasks need it | later | `coordinator` | `runner` |
| `orchestrator-profiles` | The settings of a run are saved under a name as a run profile, as the prototype's Agent setup page does: the run agent, the review steps in their order with their limits, and the run's limits, each agent with its provider, model, effort, and skills. A profile is for all projects or for the chosen ones, and each project starts with one default: its own, or else the general default ([design](./designs/setup-for-projects.md)). You can pick another profile of the project when you start or delegate a task, such as one with other providers when a limit is near. The run keeps a copy of it, so editing the profile later changes no run that already started. A profile names a model family, such as `opus`, without a version. When a run starts, each family in its copy becomes an exact version, and every step, retry and resume passes that version, also after a newer one is released. A provider can still switch to a fallback model, and the step records it. Codex and Antigravity do not report the model that ran, so for them the run records what it passed. A profile also lists the skills and MCP servers of each step, and a step gets only those and nothing from your machine: for Claude, `--mcp-config` with `--strict-mcp-config` can do this; how Codex and Antigravity do it is still to be found, so finding it comes first | mvp | `agent-rules` | `runner`, `shell` |
| `coordinator` | Every run has a coordinator, an agent in a container of its own. It reads your task, asks until it is clear, calls the run agents, and is the run's chat. It sees the clone read-only, and its commits are never fetched. It acts only through commands of Nightdokk: start a run agent, say the work is ready, decide an issue, change the plan, ask you, and write the report. A coordinator comes back only if statistics shows that large tasks need it | later | – | `runner`, `sessions` |
| `run-plan` | A run keeps the task's plan in versions: what to do, when it is done, and what is out of scope. The run agent writes it with you when your task is short, and the run shows the current version and its history | mvp | – | `runner`, `runs-ui` |
| `issue-triage` | The run agent decides what happens to each issue: its priority, its tags, whether it was useful, and one decision from a fixed list with a reason. It can dismiss any issue a review step logged, and asks you only when it cannot decide. After the work it names the issues that each commit fixes | mvp | `independent-review`, `run-plan` | `runner` |
| `run-decisions` | A Decisions tab in the run lists what the coordinator decided, in order, each with its reason and a link to what it is about: the route, a change of the plan, an issue, a question to you, or a note it wants to keep. A coordinator comes back only if statistics shows that large tasks need it | later | `coordinator` | `runs-ui` |
| `step-stats` | Time, tokens, loops, and issues per run agent and review step and per version of it, with the share of a review step's issues that were useful, the cost of one useful issue, and the reviews that found nothing | next | `orchestrator-profiles`, `issue-triage` | – |
| `review-status` | The pull request shows `Agent review` among its checks on GitHub: yellow until the review of the last commit is finished, green when it passed, and red only when it could not finish, such as when a review step crashed or ran out of its time or tokens | next | `review-comments` | `git` |
| `parallel-work-agents` | The coordinator runs several run agents at once, each on its own copy of the clone, up to a hard limit of the profile. Nightdokk joins their commits on the run's branch, and a conflict goes back to the coordinator. A coordinator comes back only if statistics shows that large tasks need it | later | `coordinator` | `runner`, `git` |
| `change-size` | A check counts the changes that matter, leaving out renames, formatting, generated files, and one pattern replaced in many places, and a change that is too large does not pass Checks. How to count the last kind is still to be found | later | – | `git` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  agent-rules(["agent-rules"]):::outside
  stage-columns["stage-columns"]
  round-limit["round-limit"]
  stage-proof["stage-proof"]
  independent-review["independent-review"]
  review-comments["review-comments"]
  workflow-choice["workflow-choice"]
  orchestrator-profiles["orchestrator-profiles"]
  coordinator["coordinator"]
  run-plan["run-plan"]
  issue-triage["issue-triage"]
  run-decisions["run-decisions"]
  step-stats["step-stats"]
  review-status["review-status"]
  parallel-work-agents["parallel-work-agents"]
  change-size["change-size"]
  independent-review --> review-comments
  coordinator --> workflow-choice
  agent-rules --> orchestrator-profiles
  independent-review --> issue-triage
  run-plan --> issue-triage
  coordinator --> run-decisions
  orchestrator-profiles --> step-stats
  issue-triage --> step-stats
  review-comments --> review-status
  coordinator --> parallel-work-agents
  class round-limit,independent-review,review-comments,orchestrator-profiles,run-plan,issue-triage mvp
  class workflow-choice,coordinator,run-decisions,parallel-work-agents,change-size later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Limits and pause

Each stop reason can be triggered in a test and continued from the app.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `codex-signals` | Questions from Codex are recognised. Its usage limits [already are](./designs/usage-limits.md) | next | – | `providers` |
| `antigravity-signals` | Questions and usage limits from Antigravity are recognised | next | – | `providers` |
| `usage-page` | A page with the usage limits of every provider: how much is left of the 5-hour and the weekly window and when each resets, like the page [Usage](https://github.com/pingdotgg/t3code/blob/113670341c588ceac3cc2f752c3836284e3781af/docs/user/usage.md) in T3 Code | next | – | `shell` |
| `turn-recovery` | A failed turn is retried, continued, or asks you, depending on why it failed, and a usage limit resumes reliably | mvp | – | `sessions`, `providers` |
| `model-fallback` | Settings has the tab **Models**: a default model for run agents, managers and the lead, with fallbacks in order and other models per project, and rows of replacements. An agent has **Default** or a model of its own; the lead and managers have none. When a model cannot work and its limit resets later than the minutes in Settings (30 by default), or at an unknown time, the next model takes over, and the run says which and why. Each step records the model that did it ([design](./designs/models.md)). The prototype shows it. For Antigravity it also needs `antigravity-signals` | next | `orchestrator-profiles`, `turn-recovery`, `limit-settings` | `runner`, `providers`, `shell` |
| `provider-sign-in` | The tab **Accounts** in Settings shows each AI company with its state and plan, leads you through signing in and out without a terminal, and switches a company off ([design](./designs/accounts.md)). The prototype shows it | next | – | `providers`, `shell` |
| `run-pause` | Pause a run and continue from its last finished turn. One button stops every run at its next safe point, and another resumes them all | next | `saved-starts` | `sessions` |
| `run-budget` | A dollar limit for providers that report a price, a token limit for the others, and a time limit per run | mvp | – | `sessions` |
| `limit-settings` | Settings set what a new run starts with, as the prototype's Settings page does: rounds per run, budget per run in dollars for providers that report a price, tokens per run for those that report only tokens, and a time limit. A run that reaches one stops and asks you: one more round, a budget one step higher, more time, or stop | mvp | `round-limit`, `run-budget` | `runner`, `shell` |
| `project-limits` | Stricter limits for one project, which its runs start with instead of the global ones. Whether a project may set its own is still open ([decision 8](#5-decisions)) | next | `limit-settings` | `runner`, `shell` |
| `runs-at-once` | Settings set how many runs work at once on a computer, which is 3 in the code today ([design](./designs/more-runs.md), [decision 23](#5-decisions)) | next | – | `runner`, `shell` |
| `memory-wait` | A run starts only when about 2 GB of memory is free. Until then it waits in the queue and says why, and Home says so when no run works and another program uses the memory ([design](./designs/more-runs.md)) | next | `runs-at-once` | `runner`, `shell` |
| `processor-shares` | Agents that work at once get equal parts of the processor, and Nightdokk, the project lead and the managers come first ([design](./designs/more-runs.md)) | next | – | `sandbox` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  orchestrator-profiles(["orchestrator-profiles"]):::outside
  saved-starts(["saved-starts"]):::outside
  round-limit(["round-limit"]):::outside
  codex-signals["codex-signals"]
  antigravity-signals["antigravity-signals"]
  usage-page["usage-page"]
  turn-recovery["turn-recovery"]
  model-fallback["model-fallback"]
  provider-sign-in["provider-sign-in"]
  run-pause["run-pause"]
  run-budget["run-budget"]
  limit-settings["limit-settings"]
  project-limits["project-limits"]
  runs-at-once["runs-at-once"]
  memory-wait["memory-wait"]
  processor-shares["processor-shares"]
  orchestrator-profiles --> model-fallback
  turn-recovery --> model-fallback
  limit-settings --> model-fallback
  saved-starts --> run-pause
  round-limit --> limit-settings
  run-budget --> limit-settings
  limit-settings --> project-limits
  runs-at-once --> memory-wait
  class turn-recovery,run-budget,limit-settings mvp
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Pull request and report

The control plane talks to GitHub, never the container. Approving merges the pull request and removes the run from Ready.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `run-report` | The run agent writes the run's report in the form that suits the task, with pictures or structured text: what was done, each point of Done when with its proof or why it is not proven, what differs from the plan, and last Found but not fixed, which Nightdokk writes itself: the issues left unfixed, each with its reason ([design](./designs/report-proof.md)) | mvp | `issue-triage` | `report-ui` |
| `report-page` | A full page with the run agent's report and its proofs, issues, effort, diff, and files | next | `run-report`, `run-files`, `run-diff`, `stage-proof` | `report-ui` |
| `merge-run` | Approve & merge stands on the page of a run. What is left: it moves into the report, where you see what you approve | mvp | `run-report` | `report-ui` |
| `request-changes` | Your feedback on the report starts a new round, in which the run agent continues its own session and gets your feedback. The run agent asks you what is unclear, decides what to do, and logs issues that say why the run did not get it right the first time | mvp | `run-report` | `report-ui`, `runner` |
| `pr-problems` | Failed checks, conflicts and comments already send a run back to Work. What is left: each comment becomes an issue that the run agent decides, and its decision is the answer. If you reopen a thread of Agent review or write in it, its issue goes back to Work. Comments of review bots that the project names start work too | mvp | `review-comments` | `runner` |
| `report-pictures` | A script of each project starts its program with made-up data and takes a picture of a page, without the change and with it, for the proofs in the report ([design](./designs/report-proof.md#who-takes-them)) | next | `run-report` | `report-ui`, `runner` |
| `report-choices` | Choose between visual proposals in the report | later | `report-page` | `report-ui` |
| `report-charts` | Measured results before and after a change | later | `report-page` | `report-ui` |
| `read-gateway` | An agent reads GitHub and CI through typed tools of Nightdokk, without a token, and what they return is marked as data, never as instructions | later | – | `sessions` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  issue-triage(["issue-triage"]):::outside
  run-files(["run-files"]):::outside
  run-diff(["run-diff"]):::outside
  stage-proof(["stage-proof"]):::outside
  review-comments(["review-comments"]):::outside
  run-report["run-report"]
  report-page["report-page"]
  merge-run["merge-run"]
  request-changes["request-changes"]
  pr-problems["pr-problems"]
  report-pictures["report-pictures"]
  report-choices["report-choices"]
  report-charts["report-charts"]
  read-gateway["read-gateway"]
  issue-triage --> run-report
  run-report --> report-page
  run-files --> report-page
  run-diff --> report-page
  stage-proof --> report-page
  run-report --> merge-run
  run-report --> request-changes
  review-comments --> pr-problems
  run-report --> report-pictures
  report-page --> report-choices
  report-page --> report-charts
  class run-report,merge-run,request-changes,pr-problems mvp
  class report-choices,report-charts,read-gateway later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Attention

Both lists are derived from run state and have no tables of their own.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `requests-list` | Every run that needs you, pending tool approvals among them, with a counter and a reply from the list | next | – | – |
| `request-page` | Answer a question on a full page with the run's context | later | `requests-list`, `report-page` | `report-ui` |
| `ready-list` | Every run whose pull request can be merged | next | `report-page` | – |
| `sounds` | One sound for a new request, a ready run, or a low limit | later | `requests-list`, `ready-list` | `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  report-page(["report-page"]):::outside
  requests-list["requests-list"]
  request-page["request-page"]
  ready-list["ready-list"]
  sounds["sounds"]
  requests-list --> request-page
  report-page --> request-page
  report-page --> ready-list
  requests-list --> sounds
  ready-list --> sounds
  class request-page,sounds later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Boards

You start an agent's task, its run agent plans it with you in the chat of the run, and the card moves by itself.

An [approved design](./designs/tickets-and-plan.md) changes the rules for types, stories and statuses, and replaces the waves of a manager. [Another one](./designs/design-links.md) says how designs, boards, tickets and managers belong together, and [a third one](./designs/ticket-parts.md) how a ticket is split into parts. Where the rows below differ from them, the designs win.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `boards` | A board per project with stories and tasks that you move. `boards/` is split under 400 lines first | next | – | `boards-ui` |
| `many-boards` | Several boards per project, with an archive | next | `boards` | `boards-ui` |
| `item-keys` | Every board, story, and task has a key such as `GC-123` from the project's prefix, shown on it and found by search | next | `boards` | `boards-ui` |
| `task-priority` | Each task has a priority from P0 to P4, or none. A column lists its tasks by priority, and among equals the ones that need you first | next | `boards` | `boards-ui` |
| `task-dependencies` | A task can wait for other tasks, and shows which ones it waits for | next | `boards` | `boards-ui` |
| `task-details` | A task opens beside the board or on its own page, with its description, files, comments, type, status, and relations: its story, what it depends on, what it blocks, related tickets, the issues it fixes, and the issues found in its run. An attached file is a tile with a preview, a download, and a delete button. Every change of the description is kept as a version, and two versions can be compared. Only a bug offers to link an issue it fixes. A story opens the same way. A task becomes a story when it is in no story, has no agent, no dependencies, and no linked issue; a story without tasks becomes a task or a bug. The card shows the type as a colored icon. A comment can say what was learned or what must be checked, and the card shows how many checks are left | next | `boards` | `boards-ui` |
| `ticket-parts` | You split any ticket into smaller ones, by the title of a new part or the key of an existing one. The status of the ticket follows its parts, its card shows how many are done, and the card of a part names the ticket it belongs to. If an agent works on the ticket, you choose whether the first part gets it or its run is cancelled | next | `task-details`, `task-run-link` | `boards-ui` |
| `board-timeline` | A board shows its open tasks in steps from left to right: what is in progress, what can start, and what comes after, with an arrow from each task to those that wait for it. A chain has a column for every step, however long it is. Pointing at a task marks the path to it, and a click keeps it marked. Done tasks are folded | next | `task-dependencies`, `task-run-link` | `boards-ui` |
| `roadmap-import` | The features of this roadmap become tasks on a board, with keys, priorities, and what they wait for | next | `item-keys`, `task-priority`, `task-dependencies` | – |
| `task-run-link` | Link a task to a run, and its card follows the run | next | `boards` | `boards-ui` |
| `delegate-task` | Each task that nobody has started says who does it: you or an agent. The boards manager sets it when it creates the task, and you can change it on the card. Starting an agent's task opens a run with the profile you pick, and its run agent plans the task with you before the work | next | `task-run-link`, `run-plan` | `boards-ui` |
| `task-planning` | Starting an agent's task opens its run. The run agent asks its questions in the run's chat and writes the plan: what to do and what is out of scope. The work starts after you approve the plan | next | `delegate-task` | `boards-ui` |
| `plan-in-run` | The task's card shows the plan's current version, as the run's run agent changed it, with the reasons | next | `task-planning` | `runs-ui` |
| `board-badges` | Boards show how many agents wait for you | next | `task-run-link` | `boards-ui`, `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  run-plan(["run-plan"]):::outside
  boards["boards"]
  many-boards["many-boards"]
  item-keys["item-keys"]
  task-priority["task-priority"]
  task-dependencies["task-dependencies"]
  task-details["task-details"]
  ticket-parts["ticket-parts"]
  board-timeline["board-timeline"]
  roadmap-import["roadmap-import"]
  task-run-link["task-run-link"]
  delegate-task["delegate-task"]
  task-planning["task-planning"]
  plan-in-run["plan-in-run"]
  board-badges["board-badges"]
  boards --> many-boards
  boards --> item-keys
  boards --> task-priority
  boards --> task-dependencies
  boards --> task-details
  task-details --> ticket-parts
  task-run-link --> ticket-parts
  task-dependencies --> board-timeline
  task-run-link --> board-timeline
  item-keys --> roadmap-import
  task-priority --> roadmap-import
  task-dependencies --> roadmap-import
  boards --> task-run-link
  task-run-link --> delegate-task
  run-plan --> delegate-task
  delegate-task --> task-planning
  task-planning --> plan-in-run
  task-run-link --> board-badges
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Issues and experiments

An issue with a targeted tag, logged after an experiment started, marks that experiment as not holding.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `issue-keys` | Every issue has a key from the same sequence as tasks, such as `GC-124` | next | `item-keys` | `lab-ui` |
| `issue-task-link` | Link an issue to the board tasks that fix it, and see it from both sides | next | `boards` | `lab-ui`, `boards-ui` |
| `experiments` | Create and edit experiments with dates, target tags, and an outcome | later | – | `lab-ui` |
| `prevention` | See which tags came back after an experiment started | later | `experiments` | `lab-ui` |
| `experiment-reports` | The trend of each tag within one experiment | later | `experiments` | `lab-ui` |
| `prevention-reports` | One tag with every experiment that targeted it | later | `prevention`, `experiment-reports` | `lab-ui` |
| `friction-issues` | A failure that keeps coming back is noticed by itself, and Nightdokk offers to log it as an issue | later | – | `lab-ui` |
| `run-retro` | After a run is approved, its run agent goes through the run's issues and records for each why the process let it happen, tied to the agent, the step, and its version | next | `issue-triage`, `merge-run` | `lab-ui` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  item-keys(["item-keys"]):::outside
  boards(["boards"]):::outside
  issue-triage(["issue-triage"]):::outside
  merge-run(["merge-run"]):::outside
  issue-keys["issue-keys"]
  issue-task-link["issue-task-link"]
  experiments["experiments"]
  prevention["prevention"]
  experiment-reports["experiment-reports"]
  prevention-reports["prevention-reports"]
  friction-issues["friction-issues"]
  run-retro["run-retro"]
  item-keys --> issue-keys
  boards --> issue-task-link
  experiments --> prevention
  experiments --> experiment-reports
  prevention --> prevention-reports
  experiment-reports --> prevention-reports
  issue-triage --> run-retro
  merge-run --> run-retro
  class experiments,prevention,experiment-reports,prevention-reports,friction-issues later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Agents and skills

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `library` | Browse the agents and skills your providers share | next | – | `library-ui` |
| `library-versions` | Choose the main version and see which version a run used | next | `library` | `library-ui` |
| `library-editing` | Edit instructions, which creates a new version | later | `library-versions` | `library-ui` |
| `skill-usage` | Which skills each step used, with their time and tokens | later | `library-versions`, `run-activity` | `runs-ui` |
| `library-stats` | Compare usage, errors, and issues between versions | later | `skill-usage` | `library-ui` |
| `skill-expectations` | Say when a skill should be used: which agents, run tags and areas (`ui`, `backend` and the others in each project's config) are expected or not expected, all of them by default. Every condition has to match. The areas of a run come from its changed files and its own project's config, as the `area` labels do; in a project with no areas only agents and tags count, and the page says so. Nightdokk compares this with what agents did, for each version of the skill, and shows the steps where the skill was expected and not used, where it was used although marked as not expected, and, if you switch it on, any other use as suspicious. It starts with Claude; a step of another provider says "cannot tell" until its log is shown to name the skills it used. The expectation is kept in Nightdokk and never given to the agent | later | `skill-usage` | `library-ui`, `runs-ui` |
| `issue-discovery` | Compare what agents found with what your review found | later | `library-stats`, `independent-review` | `library-ui` |
| `agent-rules` | Agents get Nightdokk's rules and skills read-only, as they were at one commit, so a rule changed later does not change a run that already started; a run shows that commit and the Nightdokk version. The skills work in Claude, Codex, and Antigravity, which keep skills in different formats and places, so one source is turned into each provider's own form. When a run starts, Nightdokk also sets up RTK's hook for the CLI in the container (`rtk hook claude`, `rtk hook codex` and `rtk hook antigravity` exist), passed with the run rather than stored in the provider's login volume; how to set a hook for Codex and Antigravity is still to be found out | mvp | – | `sessions` |
| `local-agent-setup` | One command gives the agents you run on your laptop, outside Nightdokk, the same rules and skills | next | `agent-rules` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  run-activity(["run-activity"]):::outside
  independent-review(["independent-review"]):::outside
  library["library"]
  library-versions["library-versions"]
  library-editing["library-editing"]
  skill-usage["skill-usage"]
  library-stats["library-stats"]
  skill-expectations["skill-expectations"]
  issue-discovery["issue-discovery"]
  agent-rules["agent-rules"]
  local-agent-setup["local-agent-setup"]
  library --> library-versions
  library-versions --> library-editing
  library-versions --> skill-usage
  run-activity --> skill-usage
  skill-usage --> library-stats
  skill-usage --> skill-expectations
  library-stats --> issue-discovery
  independent-review --> issue-discovery
  agent-rules --> local-agent-setup
  class agent-rules mvp
  class library-editing,skill-usage,library-stats,skill-expectations,issue-discovery later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Notes

The vault is yours, as you keep it in Obsidian: a note created there appears here, and Nightdokk changes nothing you did not ask for. In Nightdokk its notes are read as they are, and only tags are edited. A note about a project carries a tag named after the project. The docs of each project are not part of the vault: the page Project docs shows them, from the project's repository.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `vault-design` | One new Obsidian vault outside every repository, and a setting with its path. Three folders only: `Dictionary`, `Discovery` (filled by Obsidian Web Clipper), and `Notes`; no numbered or project folders, and no scripts or schemas inside. Every note has `tags`, `created`, and `updated`; a discovery also keeps the properties of the AI-Lab vault (`source_type` such as video or article, `author`, `link`, …). Links are Markdown links with readable text, `[text](./File.md)`, not `[[...]]`. The terms and their links come from the "AI Dictionary" vault and the discoveries from "AI-Lab"; hypotheses, insights, and experiments stay out, because Nightdokk has its own for them. The theme `AI Lab theme.css` and the same 11 community plugins are kept, with Supercharged Links and the hidden-properties snippet adjusted to the new folders | later | – | – |
| `vault-notes` | Read the notes of the vault: `Dictionary`, `Discovery`, and `Notes` in alphabetical order, each folder with its own icon in the Nightdokk tree, which folds, in a narrow panel you can hide; a search by title, alias, or `tag:name`; each note's properties as written, its tags and dates under the title; a Markdown link between notes opens the other note in Nightdokk, and an external link opens normally; and an "Open in Obsidian" button | later | `vault-design` | – |
| `project-docs` | A page Project docs, apart from Notes, with one entry per project with the project's colour dot, showing that project's Markdown documentation straight from its repository, read only: `README.md` as the project's home page and the files of `docs/` beside it, with links between them. Nothing is copied: the docs change only in the project, through pull requests | later | `vault-notes`, `projects-page` | – |
| `note-editing` | Add or remove a note's tags; a click on a tag searches for it. Nothing else in a note is edited in Nightdokk | later | `vault-notes` | – |
| `note-runs` | Link a note to runs, tasks, and issues, and see on each of them the notes that mention it | later | `vault-notes` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  projects-page(["projects-page"]):::outside
  vault-design["vault-design"]
  vault-notes["vault-notes"]
  project-docs["project-docs"]
  note-editing["note-editing"]
  note-runs["note-runs"]
  vault-design --> vault-notes
  vault-notes --> project-docs
  projects-page --> project-docs
  vault-notes --> note-editing
  vault-notes --> note-runs
  class vault-design,vault-notes,project-docs,note-editing,note-runs later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Project history

Day totals add up to the project total, which matches `token_usage`. The page reads existing data and adds no tables.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `project-history` | A page with what happened in a project by day, with agents and tokens ([design](./designs/project-history.md)) | next | `projects-page` | – |
| `change-rollback` | Rollback on Project history takes one bad change out of Nightdokk without an agent: a pull request, the automatic tests and the merge ([design](./designs/project-history.md)) | next | `project-history`, `merge-run` | – |
| `rollback-statistics` | The tab Rollbacks in Project history counts how often a merged change of Nightdokk is rolled back, and by which profile ([design](./designs/rollback-statistics.md)) | next | `change-rollback` | – |
| `pr-insights` | The Overview tab of Statistics charts merged pull requests and the median time to merge, by day, week, or month | later | `project-history`, `merge-run` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  projects-page(["projects-page"]):::outside
  merge-run(["merge-run"]):::outside
  project-history["project-history"]
  change-rollback["change-rollback"]
  rollback-statistics["rollback-statistics"]
  pr-insights["pr-insights"]
  projects-page --> project-history
  project-history --> change-rollback
  merge-run --> change-rollback
  change-rollback --> rollback-statistics
  project-history --> pr-insights
  merge-run --> pr-insights
  class pr-insights later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Managers

Every action a manager takes is visible in the same place as the manual one. A chat merges nothing: a manager approves finished work only as its setting **Who approves finished work** allows ([approved design](./designs/who-approves.md)).

The Control Plane keeps each manager's conversation, one thread per manager and context (Boards keeps one per board), with the time and the files of each message. It survives a reload and another device, and the manager reads its earlier messages before it answers. The prototype keeps these threads only in memory, until the page reloads.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `small-tasks` | The board **Small tasks**, the first one on Boards, for tasks that need no manager of their own. **Done** shows the last 7 days, and **Show older** the rest ([design](./designs/home.md)) | next | `boards` | `boards-ui` |
| `project-lead` | One lead for each project, with one conversation that never ends. It makes a task of something small, puts one story with a few tasks on Small tasks, makes a board of several stories, keeps an idea and answers a question, and it never does long work itself. Every manager chat can take the full screen ([design](./designs/home.md)) | next | `manager-boards`, `small-tasks` | – |
| `home-page` | **Home**, the page Nightdokk opens with: what needs you, what works and what is done in one project, collected from its boards, beside the chat with its lead ([design](./designs/home.md), [questions about a design](./designs/design-questions.md)) | next | `project-lead` | `shell` |
| `lead-setup` | The page **Lead setup**, opened from Home: a profile for the lead of each project with its effort, skills and helper agents, which work in a thrown-away copy of the project ([design](./designs/lead-setup.md)) | next | `home-page` | `shell` |
| `design-approval` | In **Lead setup** you choose who approves designs: always you, the lead with the doubtful points left to you (Auto), or always the lead. A design reviewer checks each one first ([design](./designs/design-approval.md)) | next | `lead-setup` | – |
| `design-page` | A design is read by parts, each with its picture; two versions compare part by part; a story and its design are one page with one status ([design](./designs/design-page.md)) | next | `lead-setup` | – |
| `lead-rollback` | You tell the lead what is broken, and it rolls back the change that causes it, asks first, or only suggests it, as **Who starts rollbacks** in **Lead setup** says ([design](./designs/project-history.md)) | next | `lead-setup`, `change-rollback` | – |
| `manager-agents` | The agents manager, a chat on the Runs page and the last of the managers to build. It plans a run with you in conversation and fills in the Create new form (profile, task, and limits) for you to review and start; it never starts the run itself. What happens inside a run is the run agent's work, not a manager's | next | `manager-boards`, `orchestrator-profiles`, `limit-settings` | `runs-ui` |
| `manager-boards` | The boards manager, the first manager and the one that matters most: a chat that organises boards, splits work into tasks, and says who does each one: you or an agent. The plan of an agent's task is written later, by the run agent of its run | next | `delegate-task`, `task-planning` | `boards-ui` |
| `manager-approval` | For each manager you choose who approves the finished work of its tasks: always you, the manager with the risky runs left to you and the reason (Auto), or always the manager. A new manager starts with Auto. The list of finished runs names who approved each one | next | `manager-boards`, `merge-run`, `request-changes` | `report-ui` |
| `wake-by-run` | A manager wakes up by itself when a run it follows asks, waits for approval, fails, stops at a limit, is merged or is cancelled. A board manager follows its board and all its runs, the lead the managers and the runs without a board manager. A grey message in the chat says what woke it, and **Wakes up for** lists what it follows ([design](./designs/wake-up.md)) | next | `manager-boards`, `project-lead` | `sessions` |
| `wake-by-ticket` | A manager follows a story, a task or a bug, also of another board, and wakes up when it is done, closed as **Won't do** or opened again ([design](./designs/wake-up.md)) | next | `wake-by-run` | `sessions` |
| `wake-by-manager` | A manager follows another manager, and wakes up when it asks something or needs an approval ([design](./designs/wake-up.md)) | next | `wake-by-run` | `sessions` |
| `wake-by-board` | A manager follows a board, and wakes up when all its tasks are done, none can go on, or a task became free through another board ([design](./designs/wake-up.md)) | next | `wake-by-run`, `task-dependencies` | `sessions` |
| `wake-by-time` | A manager chooses a time, once or again and again, writes down what to do then, and gets these words when it wakes up. A computer that was off or asleep wakes it once ([design](./designs/wake-up.md)) | next | `wake-by-run` | `sessions` |
| `wake-after-limit` | A manager that you paused, or whose AI has no limit left, keeps what happens and the times that passed. When you go on, or after the reset, it wakes up and gets all of it as one message ([design](./designs/wake-up.md)) | next | `wake-by-run`, `turn-recovery` | `sessions`, `providers` |
| `manager-experiments` | A chat that creates experiments and explains their reports | later | `manager-boards`, `experiment-reports` | `lab-ui` |
| `manager-prevention` | A chat that explains repeated issues | later | `manager-boards`, `prevention-reports` | `lab-ui` |
| `manager-knowledge` | A chat on the Notes page that summarizes a discovery, suggests links to notes and Dictionary terms, and tags you already use. It edits notes only later and only on request, with its own skills | later | `manager-boards`, `vault-notes` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  boards(["boards"]):::outside
  change-rollback(["change-rollback"]):::outside
  orchestrator-profiles(["orchestrator-profiles"]):::outside
  limit-settings(["limit-settings"]):::outside
  delegate-task(["delegate-task"]):::outside
  task-planning(["task-planning"]):::outside
  merge-run(["merge-run"]):::outside
  request-changes(["request-changes"]):::outside
  task-dependencies(["task-dependencies"]):::outside
  turn-recovery(["turn-recovery"]):::outside
  experiment-reports(["experiment-reports"]):::outside
  prevention-reports(["prevention-reports"]):::outside
  vault-notes(["vault-notes"]):::outside
  small-tasks["small-tasks"]
  project-lead["project-lead"]
  home-page["home-page"]
  lead-setup["lead-setup"]
  design-approval["design-approval"]
  design-page["design-page"]
  lead-rollback["lead-rollback"]
  manager-agents["manager-agents"]
  manager-boards["manager-boards"]
  manager-approval["manager-approval"]
  wake-by-run["wake-by-run"]
  wake-by-ticket["wake-by-ticket"]
  wake-by-manager["wake-by-manager"]
  wake-by-board["wake-by-board"]
  wake-by-time["wake-by-time"]
  wake-after-limit["wake-after-limit"]
  manager-experiments["manager-experiments"]
  manager-prevention["manager-prevention"]
  manager-knowledge["manager-knowledge"]
  boards --> small-tasks
  manager-boards --> project-lead
  small-tasks --> project-lead
  project-lead --> home-page
  home-page --> lead-setup
  lead-setup --> design-approval
  lead-setup --> design-page
  lead-setup --> lead-rollback
  change-rollback --> lead-rollback
  manager-boards --> manager-agents
  orchestrator-profiles --> manager-agents
  limit-settings --> manager-agents
  delegate-task --> manager-boards
  task-planning --> manager-boards
  manager-boards --> manager-approval
  merge-run --> manager-approval
  request-changes --> manager-approval
  manager-boards --> wake-by-run
  project-lead --> wake-by-run
  wake-by-run --> wake-by-ticket
  wake-by-run --> wake-by-manager
  wake-by-run --> wake-by-board
  task-dependencies --> wake-by-board
  wake-by-run --> wake-by-time
  wake-by-run --> wake-after-limit
  turn-recovery --> wake-after-limit
  manager-boards --> manager-experiments
  experiment-reports --> manager-experiments
  manager-boards --> manager-prevention
  prevention-reports --> manager-prevention
  manager-boards --> manager-knowledge
  vault-notes --> manager-knowledge
  class manager-experiments,manager-prevention,manager-knowledge later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Quality

Coverage only says which lines ran. These features show whether the tests would notice a wrong change, keep the code free of what agents could copy by mistake, and measure whether a change to how agents work helped.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `mutation-tests` | Mutation testing, StrykerJS for TypeScript and mutmut for Python, shows which changes to domain logic no test notices. It runs weekly and on demand, on `core/` and the domain code only, not on every pull request; the score may only go up | next | – | – |
| `agent-evals` | A fixed set of tasks, run on demand, shows whether a change to rules, skills, or the model made agents better or worse, with results per version | next | `agent-rules`, `library-versions` | – |
| `context-size` | Each run records how many tokens its agent's first call takes, so rules or tools that make it grow are visible | next | – | `providers` |
| `golden-scenarios` | Whole runs, from start to merge, are tested with the real runner on a fake agent, reviewer, and GitHub, and a virtual clock | next | `independent-review`, `merge-run` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  agent-rules(["agent-rules"]):::outside
  library-versions(["library-versions"]):::outside
  independent-review(["independent-review"]):::outside
  merge-run(["merge-run"]):::outside
  mutation-tests["mutation-tests"]
  agent-evals["agent-evals"]
  context-size["context-size"]
  golden-scenarios["golden-scenarios"]
  agent-rules --> agent-evals
  library-versions --> agent-evals
  independent-review --> golden-scenarios
  merge-run --> golden-scenarios
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Safe updates

Update Nightdokk while agents keep working. Their containers already survive a restart of the Control Plane; these features cover what can still go wrong. The `next` ones come before agents work unattended.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `observability` | Logs and traces show what Nightdokk, each container, and each agent did, with the run and session they belong to | next | – | `sessions` |
| `auto-continue` | After a crash or an update, a run whose container is gone continues the same session by itself | next | – | `sessions` |
| `migration-rollback` | If a new version changed the database and then does not start, Nightdokk starts the version from before the update by itself, and the database stays as the new version left it | next | `version-rollback` | – |
| `version-rollback` | Settings, Update, returns to the version from before the last update with one press and warns about the database ([design](./designs/rollback.md)) | next | – | `shell` |
| `signed-changes` | Your computer signs each pull request before its merge, and an update shows a warning for a change in `main` without a valid signature | later | – | – |
| `automatic-updates` | Simple new versions are installed by themselves. A setting turns this off, and the button **Update and reload** stays | later | `signed-changes` | `shell` |

**How the database stays.** No migration is undone, so nothing you saved is lost. The version before opens the migrated database and does not look at what is new. For that, `version-rollback` needs these rules:

- One update brings many changes, so "the version before" is the version installed now, which can be many pull requests old.
- Each migration records the oldest version that can still open the database. The update compares it with the installed version and warns before it installs, or turns **Rollback** off, when the installed one is older. The check at start obeys the same record; today an installed version ends if the database has any migration that it does not know.
- The update removes something old only if the installed version has already stopped using it. Until then the new version works with it still there, and keeps filling an old column. So a removal is a migration of its own.
- A new value in an old column counts as a change: the update lets the new version write it only if the installed version can read it. A new required column needs a default.
- CI starts the oldest recorded version on a migrated database with new data, and saves with it, for every migration that a pull request adds.
- The agent image of the version before is kept and switched back with it.

**What `version-rollback` leaves of `migration-rollback`.** The button covers a version that starts but works badly. A new version that does not start goes back in the same way, with no one at the computer. Once the new version has answered, nothing goes back by itself.

**When to build `migration-rollback`.** Build it before you use Nightdokk every day: you may update from a tablet, away from the computer. Until it is built, the database is [restored by hand](./development.md#restoring-the-database-after-an-update).

**Ideas for `automatic-updates`.** Not decided yet.

- The setting has three values: off, only simple changes, and all. The last one also installs migrations, so it waits for `migration-rollback`.
- `main` can change dozens of times a day, so several changes are installed together, at most once in a few hours.
- An update must first know what kind of change it brings:

| Change | Installed | What you see |
|---|---|---|
| Only the page | By itself | Nothing is blocked. The page offers to load the new version |
| Other code | By itself | The page stays open and agents keep working. For a short time nothing can be sent |
| A migration | By itself, with the value "all", if the version before can open the database. Otherwise only by you | The same, for longer. If the new version does not start, the wait includes the rollback |
| Packages, the session image, or the scripts that start Nightdokk | Only by you | A notification says that a version waits, and why |

- An open page is never reloaded by itself, because you may be writing. While the backend restarts, the page says so and keeps the text you typed.

**Ideas for `signed-changes`.** Not decided yet. They protect against someone who got into the GitHub account.

- The private key is in the keychain of your computer, never on GitHub or in the container of an agent.
- The signature covers the changes, whitespace included, the number of the pull request, and its design note. It is made right before the merge, because a new commit makes it invalid.
- It is a hidden mark in the description, such as `<!-- nightdokk design=design-41 sign=... -->`. The description becomes the body of the squash commit, so an update can check every new commit of `main` against its own changes. The check of descriptions must then allow the mark.
- Without a valid signature nothing is installed by itself. With the button it is, after you confirm the warning.
- A pull request made on another computer has no signature. If `main` changed near the same lines, the pull request is signed again.
- It does not help if the computer itself is broken into, if an agent there is tricked into a harmful change, or if a package is harmful.

<!-- generated:diagram -->
```mermaid
flowchart LR
  observability["observability"]
  auto-continue["auto-continue"]
  migration-rollback["migration-rollback"]
  version-rollback["version-rollback"]
  signed-changes["signed-changes"]
  automatic-updates["automatic-updates"]
  version-rollback --> migration-rollback
  signed-changes --> automatic-updates
  class signed-changes,automatic-updates later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Done when

Only the features that come up first. Add the others when their turn comes.

| Feature | Done when |
|---|---|
| `agent-artifacts` | A screenshot made by a real agent is listed, Nightdokk's own log files are not, and their names are kept in one module |
| `item-keys` | A moved or deleted item keeps its key, a new one never reuses it, and two projects cannot share a prefix |
| `codex-signals` | A recorded question and a recorded limit put the session in `waiting_input` and `paused_limit` |
| `antigravity-signals` | The same as for Codex |
| `orchestrator-profiles` | A profile saved with its run agent, review steps, and skills is picked when a run starts, and the run keeps its copy: editing the profile afterwards changes the run's recorded settings in no way, and a restart keeps both. A step that starts or resumes after a newer version of a family is released still gets the version the run started with. A step whose profile lists no MCP server starts with none, even if your own settings define some, in all three providers. A profile can turn the provider's web tools on, and without that they stay off |
| `coordinator` | A test shows that a commit made in the coordinator's container never reaches the run's branch. Its instructions tell it to write down at once what matters, in the plan, a decision, or an issue. It continues one conversation from turn to turn; only after a crash or a lost session does it start again from the plan, the decisions, the open issues, and the last run agent's result. Its tokens are shown per run. Each command has an id that the sender makes, and the same id sent again returns the first answer, so a retry starts no second run agent. The Control Plane decides which commands exist and which run they act on; nothing the agent writes in its container adds one |
| `run-plan` | The first version is kept, each change is a new version with its reason, a review step gets the current version read-only, and only the run agent's command changes it |
| `issue-triage` | Review does not open while an issue has no decision, or is decided as fix now and not fixed. Nightdokk gives the run agent the list of open issues and returns the ones it left out; after 3 attempts the run stops and asks you. A decision without a reason, and a fix whose commit is not in the pull request, are refused with the cause. An issue decided as out of plan offers a new task. The report lists the dismissed issues. Each command of the agent has an id that the sender makes, and the same id sent again returns the first answer. The Control Plane decides which commands exist and which run they act on; nothing the agent writes in its container adds one |
| `turn-recovery` | Tests cover each class: a transient error is retried up to 3 times with a growing delay, a turn limit continues once, a model refusal asks you, and a 429 without a reset or a 529 is [an overload](./designs/usage-limits.md) while a 503 is not. A usage limit resumes at the latest of its reset times, or tries once an hour while none is known. After an overload the session tries after 2, 5, then every 15 minutes and never fails, and fewer runs of that provider start at once until some starts have worked. It never resumes twice for the same known reset: the second hit without progress fails the run |
| `model-fallback` | With a reset 30 minutes away or less, the agent waits and keeps its conversation. With a later or unknown reset the next model takes over at once and starts the step again with the changed files, the plan, and the findings; a review starts from the beginning. With no model that can work, the run waits for the limit that is full first. The next step tries its first model again, and waiting does not count as working time |
| `round-limit` | Loops from Checks, Agent review, and your feedback are counted separately. A review step that reached its own limit does not run again in that run. Continuing gives back the round that was refused. Two rounds in a row that close no issue, fix no check, and resolve no conflict stop the run |
| `run-budget` | Time counts only while the run works, not while it waits for you, CI, a provider limit, or a free slot. A soft alert offers to continue, split, or trim the task before the hard limit, which goes with every turn. A limit the provider cannot enforce, such as dollars for one that reports only tokens, is refused at start |
| `saved-endings` | You can write to an agent again after it ended its answer, failed or was cancelled, but not after its session was archived |
| `saved-starts` | Tests stop Nightdokk at every step of a start and a reply. After the restart the agent never gets the message twice, and a message that did not reach it is sent or the session shows why not. Two sessions get replies at the same time |
| `provider-config-lock` | In a real session of Claude and of Codex, an agent writes settings, a hook, and an MCP server into its state volume, and the next session of that provider loads none of them. A session finds its own conversation after a resume and none of another session. Signing in and refreshing the token still work |
| `login-broker` | A search of the whole container finds no token of a provider that uses the broker. The token is added only over HTTPS, only for the provider's hosts and the paths its CLI needs, and a request to any other place gets none. An expired token is refreshed without a sign-in. A provider that cannot use the broker is named in Settings, with the advice to use a separate account. An agent can still use up the subscription, which `run-budget` limits |
| `run-pause` | Stop all uses up no round, and resume all continues only the runs it stopped. A run is shown as paused only after its container has stopped. If the stop is not confirmed, the run says so, you can try again, and no agent starts in it |
| `stage-proof` | An agent's claim that the tests passed is checked against the pull request's CI |
| `independent-review` | A review names the commit it read, and a new commit cancels it. No run reaches you before an agent has read its current commit, unless no step fits: the constant `AGENT_REVIEW_IS_BUILT` and its temporary test are gone. The review rules come from the base branch, and no review step can change the run's clone. From the second round on, a step also gets the issues already decided, so it does not raise them again. If a fix did not work, the step returns that same issue, which is then open again, and logs no new one. Each issue names the step that found it. The areas and the size are worked out before each Agent review from all changes of the run, by the project's own rules, as the `area` and `size` labels are. A step that no area or size calls for is recorded as skipped with the reason and does not hold the gate. When the project sets no areas, a step's areas do not limit it, and when no step fits, the run says No review in its stages and where you approve it. Each reviewer counts as a container. After a fix, every step that fits the whole change runs again. Every step ends with one result: no problems, findings, skipped, or could not finish. An empty answer never counts as no problems, and a step that could not finish holds the round and asks you, with the findings of the others kept. A verdict in the wrong form, or with a file or line that does not exist in the commit, goes back to the same session with the exact mistakes, and nothing of it is logged until all of it is valid; after 3 attempts the step could not finish. Each finding says whether the change is wrong, whether something was forgotten, or whether the problem was there before, and names the place of the problem and the part of the change it relates to. For something forgotten, such as a fix made in 3 places out of 5, one finding lists all the forgotten places |
| `review-comments` | Only Nightdokk writes to GitHub, and a review step has no token. The findings of a round are published together, after its last step. Every finding becomes a thread that can be resolved, also when its place is not in the diff: the thread is then at the related line of the change, or on a changed file when there is no such line, and its text links to the real place. Nightdokk adds a hidden mark to every comment, with the ids of the issue and the run, the round, and the step, and to every reply also the result and the commit. By the mark it tells its own comments from yours, which come from the same account, and trusts it only if it wrote that comment. An issue that waits for your decision keeps its thread open. The open threads of Agent review do not fail Checks and do not count as a second loop. The summary appears only when the review passed, and a later review of the same pull request updates it. While GitHub cannot be reached, the issues are decided and fixed as usual, and the comments are sent later, none of them twice. If Nightdokk stops after GitHub took a comment and before the database saved it, the next start finds the comment by its account and by the mark of a comment that was still to be sent, and saves it instead of sending it again. Only then does a mark count without a saved comment |
| `review-status` | The status belongs to one commit, so a new commit starts yellow. Nightdokk sets it from its own records and never reads it: a green status set by someone else opens nothing. Checks do not wait for it. The GitHub token check before a push includes the permission to write statuses |
| `step-stats` | Every number comes from Nightdokk's database, never from the text of comments. Whether an issue was fixed and whether it was useful are two numbers. Verdicts returned for a wrong form are counted per step and model |
| `pr-problems` | Each comment has one issue and one answer, also when the run agent decides not to change anything. Nightdokk's own comments never start work, and neither does a bot that the project does not name. After Fix conflict the run comes back to you with a summary of what changed since your review |
| `report-pictures` | Both pictures of a page come from the project's script, in a container without internet, with the same data and size. A new page has only After. A project without a script has no pictures |
| `merge-run` | The report shows the change, its checks and its review next to the button, and the button names the commit that the report is about. A merged commit that is not the reviewed one is shown as such |
| `run-takeover` | Commits you add are in the branch the gates read, and no agent writes while the run is yours |
| `run-message` | A message is saved before it is passed on, and its sender can change it or take it back until the agent has read it. A pause, a failure or a limit keeps the messages that wait, and going on passes them on in order. When the run is merged or cancelled, its chat is closed and they stay in it, marked as not delivered. Your words count more than those of the lead, and the lead's more than a manager's |
| `manager-approval` | Only you change the setting, and a manager has no command for it. A run without a manager waits for you. A manager approves the commit that passed the gates, never while a check fails or the change conflicts. Of your decision and the manager's, the first counts. A new position counts at once, also for runs that wait: after a change to Always you no manager merges, also one that is checking. What is merged stays merged |
| `tool-approvals` | An answer counts for one request, by its id, and a second answer is refused. Only you can answer: the run agent and the managers have no command for it. A request lives as long as its container. After Nightdokk restarts it is shown again if the container still waits, and a pause, a cancel, or the end of the container closes it as expired |
| `worktree-cleanup` | Tests cover a worktree with each kind of work that must be kept. A check that fails, such as Git not answering, also keeps it |
| `task-planning` | An approval is bound to a hash of the plan and settings, so a change cancels it, and it expires. The button works only 2 seconds after it appears |
| `auto-continue` | The agent is told to check whether its commit, push, or `gh` call already happened. More than 3 continuations in 5 minutes stop the run as `stalled`, and a planned restart does not count |
| `migration-rollback` | A version that migrates a real database and then does not start is left without anyone at the computer: the version before runs on the same database, and what was saved before the update is there. A power cut on the way leaves it done or not begun, and the next start finishes it. A device disconnected during the update stays disconnected |
| `context-size` | A test with a recorded session of each provider shows the number in the run, or "unavailable" where the provider reports none |
| `golden-scenarios` | A run that passes, one that loops to its round limit, and one that stops on a usage limit and resumes pass in CI without a real CLI or a real wait |
| `remote-access` | No port is open to the internet, only listed routes answer a remote device, and approving, starting, and merging are signed with a hardware key |
| `read-gateway` | A real agent reads a pull request's checks with no GitHub token in its container |
| `friction-issues` | The same failure 3 times in 14 days offers one issue, and not a second one for the same failure |
| `agent-rules` | The same skill is found and usable in a real session of each of Claude, Codex, and Antigravity, and a skill that cannot be written in one provider's format is reported instead of being left out. A blind test of the same task with and without RTK compares the tokens each run used |
| `skill-expectations` | A recorded Claude session that loads a skill and one that does not give "used as expected" and "expected, not used". A skill the agent did not have, an unfinished step and a run with no skill record are never counted as a miss, and changing the expectation compares the earlier runs again |
| `run-activity` | After the laptop sleeps or the Control Plane restarts, the chat catches up through `Last-Event-ID` with no gap and no event twice |

### Projects to read first

Open-source projects that solve a part of the same problem, compared with this plan on 2026-12-29. Read the code named here before you build the feature.

| Project | Read before | What to look at |
|---|---|---|
| [T3 Code](https://github.com/pingdotgg/t3code) | `run-plan`, `saved-starts` | One lock per conversation, command ids, and what happens to unfinished actions after a restart |
| [Omnigent](https://github.com/omnigent-ai/omnigent) | `issue-triage`, `login-broker` | Commands from a sandbox, and the proxy that adds the token |
| [Agent Orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) | `pr-status`, `pr-problems` | How often it reads GitHub, and how it avoids sending the same problem twice |
| [Paseo](https://github.com/getpaseo/paseo) | `run-message`, `run-pause`, `tool-approvals` | Messages that wait, and a stop that is not confirmed |

### Later
- **More machines:** run the Control Plane around the clock on a Linux host, reached for example over Tailscale, with several execution nodes: a laptop, a Linux server, and a Linux GPU machine. A small agent on each node implements the same `ExecutionNodePort` over HTTP/WebSocket, with a heartbeat. This includes GPU passthrough.
- **Off-machine backups:** copy database backups, configuration, and artifacts one way to the main laptop.
- Screenshots of every round with comparison in the report. Depends on decision 3.
- Not scheduled: raising a run's limit from the details, separate logs per attempt, global search, keyboard navigation.

## 5. Decisions

**Made**

- Work is followed by two gates: Checks, where Nightdokk waits for the pull request, and Agent review. Code enforces both, and no agent has a command that passes one.
- A run has one run agent, which answers for the result. It changes the code, decides what happens to each issue with a reason on record, and writes the plan and the report. One agent keeps the whole task in one conversation, so nothing is read again or lost on the way. A coordinator comes back only if statistics shows that large tasks need it.
- The run agent and each review step is a session of its own in a container of its own, so each can have another provider, its own limits, and its own numbers. The review steps that fit run at the same time and read copies of the change.
- The run agent continues one conversation and writes down at once what matters. Its records are there so nothing is lost, not to replace the conversation: it starts again from them only after a crash or a lost session. The provider's compaction is not triggered by a timer.
- Nightdokk starts no single agent. You work with a run or with a manager; a session you start in a provider's own app is shown read-only (`session-mirror`).
- An issue is one thing, whether a review step, a check, the run agent, or your feedback logged it. There are no separate findings.
- Nightdokk's database is the source for issues, their state, and all statistics. The threads on GitHub are a copy to read and to answer in, so a review also works while GitHub is down. Only Nightdokk's code writes them, never an agent.
- Agent review never approves a pull request on GitHub: approving happens in Nightdokk, and GitHub does not let an account approve its own pull request.
- You pick the run profile when you start or delegate a task.
- Nightdokk does not check a run agent's handoff by code yet: the run agent decides whether the work was done.
- A loop counts only when a stage or your review sends the run back. Your answer to a question does not.
- Limits are in dollars where the provider reports a price, otherwise in tokens.
- Every action outside the database, such as a push or a merge, has a rule for the case that Nightdokk stops in the middle. An action that is safe to repeat, such as a push or stopping a container, is repeated. Opening a pull request, a comment, a merge, and rerunning a check first look on GitHub whether it already happened. If that cannot be found out, the run asks you.
- Only you answer a request for permission, never the run agent or a manager.
- One branch per run, across all stages.
- Sounds are generated by the app; there are no sound files.
- One priority scale, P0 to P4, for tasks and issues.
- Only P0 is red; an open P1 is amber, and the rest is grey.
- A project's key prefix never changes after the project is created, because its keys are quoted in pull requests and notes.
- A task may wait for a task on another board of the same project, but never for one of another project.
- Inside a board column, tasks go by priority. Among tasks of the same priority, one whose agent needs you comes first.
- Ready fills itself: a task that nobody has started is in Ready when every task it waits for is done, and in Waiting otherwise. You cannot drag a task between the two.
- The Control Plane is in TypeScript (`server/`), like the pages. What touches Podman, Git and the files of agents stays in Python. A program on a remote node may be written in Rust or Go, because the protocol between them, the API and event types, and the SQL migrations do not depend on a language.
- SQLite stays until `load-test` shows a limit. Storage is behind repository ports, so it can be replaced.
- The sidebar shows the pages of daily work and Agents & Skills in one flat list without groups. The Map groups all pages into families: Notes with Designs; Agents with Runs and Sessions; Projects with Boards, Project docs and Project history; Statistics with Blind test; Issues with Prevention and Experiments; Setup with Agent setup, Agents & Skills and Settings.
- Sessions Nightdokk started can ask for permission before a tool call; you allow or deny that one call in Nightdokk, by its id, and a denial can carry a reason the agent reads. The steps of a run in containers run without asking by default, because the container is the boundary.
- Sessions Nightdokk did not start, such as Claude Desktop's, are shown read-only: Nightdokk never writes to them or answers their permissions. Taking one over is not planned.
- Agents get rules and skills mounted read-only from a copy taken at one commit, not copied into their worktree and not passed as prompt flags (`agent-rules`).
- The MVP starts runs from a start form on the Runs page, on Nightdokk's own repository and without boards. Until `delegate-task`, tasks are not linked to runs, and agents start from your laptop.
- Dictation is recognised by Whisper on your computer, not by the browser, which knows one language at a time and does not work in the Claude app's browser, and not by a cloud service. Before `speech-to-text` is built, a script measures its time, memory, and quality for Ukrainian, English, and both on your laptop, for the grey preview while you speak as well as for the final text. Until then the prototype's dictation uses the browser's recognition as a stand-in.
- The table of runs shows stages as one bar inside the Stage column, not a column per stage, so the table fits without scrolling sideways. Rounds get their own column: `2/7` and a mark for the last round (✓ passed, ✗ failed, ↩ sent back).
- Statuses are written in capital letters, and a running status blinks its dot without changing its size.
- Every color, corner, shadow, line, padding, font and chart style comes from one file per theme, such as `frontend/src/styles/themes/shift-log.css`, with colors in OKLCH and a light and a dark side. A theme changes the look, never the layout or the content. Selection, focus and hover use the one accent; needs you, running, ready, done and failed each have one color, paired with a mark of its own shape. Text keeps 7:1 and marks 3:1 on every surface, checked in `frontend/src/styles/theme.test.ts`. Status badges are neutral text on a soft tint with a colored mark.
- Run limits (`limit-settings`) start at 7 rounds, $5 for providers that report a price and 2M tokens for the others. A run keeps the limits it started with. At a limit it stops with the reason `round_limit`, `cost_limit`, or `time_limit` and asks: continuing adds one round, doubles the budget, or adds time. The default time limit is still open (decision 9).
- Pull requests are on GitHub only. GitLab, Bitbucket, and other hosts are not planned; a repository without GitHub still gets its branches, without a pull request.
- Checks run in each project's own CI, not on your machine: the pull request is opened after Work, before Agent review, and Checks pass when CI is green and it has no conflict and no unresolved comment other than the threads of Agent review. A project's Git hooks are only an early warning, because an agent can skip them. A check the branch broke, a conflict, and an unresolved comment each send the run back to Work by itself and count as a loop, so you do not have to pass them on. Only a conflict in a run that is ready for your review waits for you (`pr-problems`). When the GitHub Actions minutes ran out, Nightdokk asks you whether to continue this run without CI.
- Mutation testing runs weekly and on demand on `core/` and the domain code, never on every pull request (`mutation-tests`). A profile may also add it as a review step with a limit of its own.
- The vault owns notes, because Obsidian is the editor you already use: Nightdokk shows a note's properties as written and adds no status of its own. There is one vault, outside every repository, with three folders, `Dictionary`, `Discovery`, and `Notes`, shown as a tree on the Notes page. Tags are the one thing Nightdokk changes, and only when you add or remove one; the notes manager may edit notes later, on request. A project's own docs are not kept in the vault: they are read from its repository.
- A manager is the same chat on every page. The page gives it its context, and a role, versioned in Agents & Skills like an agent's, says what it is for, what it does on its own, what only after you confirm, and what never.
- The backend reads and writes the vault's Markdown files itself (`vault-notes`, `note-editing`), so notes work while Obsidian is closed. The Obsidian CLI talks to the running app, so it is only an extra when Obsidian is open: search, tags, renames that update links, and unresolved links. Opening a note stays an `obsidian://` link, and the prototype does not change.
- Every action on a session is saved in the database first, and one executor per session carries it out. A cancel is remembered while Podman does not answer, and replies wait only for others of the same session. The reasons are in the [design](./designs/session-actions.md).
- Daily backups are on from the start for a new installation, and every daily and weekly copy passes SQLite's `quick_check` before it counts. An older installation keeps its setting. You can switch them on or off in Settings.

**Open**

- **2. Estimated prices** for token-only providers: show tokens only, or add an estimate from a versioned price table marked as an estimate? Recommended: tokens only until a comparison needs it.
- **3. Who captures screenshots:** the agent in each round, or a fixed script per project run after each round. Recommended: the script, so rounds compare cleanly. Also decide what runs without UI changes attach instead. The design [More runs](./designs/more-runs.md) has the system take the pictures, for one run at a time.
- **4. Context usage:** no provider integration reports it today. Show an approximate value, or leave it out? Recommended: leave it out until it can be measured.
- **6. Managers** (`manager-boards`): which model each role sets, and whose limits they use.
- **7. Agents and skills** (`library`): do their files in the provider's folders stay the source of truth, or does Nightdokk keep the versions? Recommended: the files stay the source, and Nightdokk stores a copy of each version a run used.
- **8. Limits per project** (`project-limits`): may a project override the global limits? Recommended: yes, but only to tighten them, so a repository cannot raise what you set.
- **9. Default time limit** (`run-budget`): how long a run may work before it asks. Recommended: 2 hours of working time; waiting for you or for a provider limit does not count.
- **10. Where the dictionary comes from** (`vault-design`): the content of the 72 terms of the "AI Dictionary" vault originally comes from a source that is not recorded. Find it before the vault is ever published.
- **11. Agent commands** (`run-plan`, `issue-triage`): how an agent in a container sends its commands to the Control Plane and reaches nothing else. Recommended: a token for each session, valid only for its own run, and a list of commands kept in the Control Plane. The way out of the container is still to be tried, because its network reaches only the proxy.
- **12. Review steps at once** (`independent-review`): how many containers your machine carries. Measure with the container load of a run first.
- **13. Checks without GitHub** (`pr-status`): a repository without GitHub has no pull request and no CI to wait for. Recommended: say so in the run and ask you whether to continue without Checks, as when the GitHub Actions minutes ran out.
- **14. Login broker** (`login-broker`): which providers let a broker outside the container hold the login. Omnigent does it for a Claude subscription, only when Claude runs through its SDK and without refreshing the token, and has no broker for a ChatGPT subscription or Antigravity. Recommended: try all three first, and build it for Claude alone if the others do not allow it.
- **17. A new run while Podman does not answer:** today it is refused, although runs can wait in a line. Recommended: put it in the line.
- **18. Errors of the provider:** a session waits 10, 30, then 90 seconds and fails at the fourth error in a row, so an outage of a few minutes can end it. For Podman it waits without a limit. Recommended: wait longer.
- **19. When silence is a failure:** 20 minutes without output count as a failure. Should such a session pause instead, and after how long? A failed session can go on with your next message (`saved-endings`), and `run-retry` covers a new try of a failed run or step.
- **20. Uncommitted changes in a run:** they are deleted with the clone, 7 days after the run is completed or cancelled if its commits were fetched, and nothing warns you. For a session you talk to directly, the question before you archive it does. Recommended: at least a warning.
- **23. Runs at once:** 3, without a recorded reason. Measure with the container load of a run first, as for decision 12.
