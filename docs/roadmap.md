# Nightdokk roadmap

> What comes next, in small features: what each one needs, and what can be built at the same time.
> Remove a feature once it is built, and describe the result in `SPEC.md`.
> How it looks is defined by the UI prototype (`npm run prototype`) and its component gallery (`npm run gallery`), not by this document.
> `SPEC.md` stays the source of truth for architecture.

## 1. What the app becomes

One calm browser workspace for everything that happens around CLI agents:

| Area | Question it answers |
|---|---|
| **Attention** (Requests · Ready · Inbox) | What needs me right now, and where do I drop a thought? |
| **Agents** (Orchestrators · Sessions) | What is running, in which stage, what did it use, and how often was it sent back? |
| **Report** (full page of a run) | Is this work good enough to merge, and what proves it? |
| **Boards** | Which stories are moving, and which task is mine or an agent's? |
| **Projects** | Which repositories do I work in? |
| **Knowledge** | What have I learned (Obsidian vault)? |
| **Statistics** (Overview · Profiles · Agents & Skills · Reviews · Compare · History) | Where do time and tokens go, what happened in each project, and which setup works better? |
| **Experiments** | Did a change to how agents work help? |
| **Stages and Blind test** | How do individual agents and orchestrators compare on the same tasks? |
| **Issues** (Issues · Prevention) | Which failures repeat, and did an experiment stop them? |
| **Agents & Skills** | Which instructions do agents follow, and which version works better? |
| **Settings** | Themes, sounds, vault, nodes. |

**State today.** The prototype covers every area with mocked data. The product UI has the prototype's layout and Shift log design, and a Settings page; features move to it from the prototype one at a time. The backend knows sessions, orchestrator runs, usage, tags, and artifacts; it does not know stages, coordinators, plans, pull requests, boards, issues, experiments, or notes. Its orchestrator is a YAML graph of steps, which the features under [Stages](#stages) replace.

## 2. Rules of the concepts

What each word means is in the [glossary](./glossary/README.md). This is what applies to them.

- **Project:** it has a marker color and a worktrees root.
- **Run:** every run is an orchestrator run with its own coordinator. Nightdokk starts no single agent: for that you use the provider's own app.
- **Stage:** the order is **Work → Checks → Agent review → Review**. A run can go back to Work from any later stage.
  - **Work:** the work agents change the code one at a time. There are three fixed roles: Reproduce, Implement, and Refactor. The profile sets one agent for each, and the coordinator chooses which of them run and in what order.
  - **Checks:** Nightdokk waits, with no agent, until the run's pull request has green CI, no merge conflict, and no unresolved comment. The threads of Agent review do not count here, because the next gate answers for them. Nightdokk runs no tests on your machine, because it could not carry them for many agents at once.
  - **Agent review:** the profile sets the review steps, each an agent with its own skills and limits: a review of the diff, a security audit, mutation testing. They report and never edit.
- **Gate:** Checks always follow Work. Agent review starts only after Checks pass. Review opens only when, for the run's current commit, the checks are green, the agent review has run, every issue has a decision, and every issue decided as fix now is fixed. A new commit cancels the checks and the agent review.
- **Coordinator:** it asks you until the task is clear, chooses the route through Work, decides what to do with each issue, writes the report, and reads your feedback. It is also the run's chat. It never changes code or commits: it writes the plan and the report, and does the rest through commands of Nightdokk.
- **Decision:** the coordinator records a route, a change of the plan, what happens to an issue, and a question to you.
- **Orchestrator profile:** it holds the coordinator, the work agents, the review steps in their order, and the limits, each agent with its provider, model, effort, and skills. You pick one when you start or delegate a task.
- **State:** queued, working, needs you, resumes by itself, paused by you, failed, done, cancelled.
- **Reason:** question, permission, sign-in, rate limit, cost or token limit, time limit, round limit, stalled, blocked.
- **Loop and round:** a gate or your feedback causes a loop. A run has `loops + 1` rounds and a maximum.
- **Priority:** tasks and issues share one scale. A task may have none. Only P0 is shown in a bright colour.
- **Proof:** a stage leaves behind the command that reproduced the bug, what was checked, not checked, and skipped.
- **Plan:** it belongs to the run, and the card of its task links to it. The coordinator writes it with you in the chat of the run, and you approve it before the work starts. It has versions: the first is kept, and only the coordinator changes it, with a reason.
- **Board, story, and task:** a board is an epic. A task may be in one story or in none. A story opens like a task, with its own description, files, comments, and relations, and shows how many of its tasks are done. A task is driven by you or by an agent. An agent's task has no column of its own; it follows the run.
- **Key:** it is the project's prefix and a number. Boards, stories, and tasks of one project share one sequence, and a number is never reused.
- **Issue:** it can come from a review step, a failed check, your feedback, or the coordinator. It keeps where it came from, the step that found it, a priority, tags, a decision (fix now, out of plan, not a problem, duplicate, deferred, needs you) with its reason, whether it was useful, and, if known, why the process let it happen. An issue decided as fix now is fixed once the coordinator names the commit that fixes it. An issue without a decision, or one that still has to be fixed, keeps Review closed.
- **Experiment:** it names the issue tags it should reduce.
- **Manager:** there is one for each of these pages: Inbox, Boards, Agents, Knowledge, Experiments, Prevention. It is the same chat everywhere: the page gives it its context, and a role in Agents & Skills says what it is for, what it does, what only after you confirm, and what never. It merges only finished work that you let it approve (`manager-approval`). The Boards manager matters most, because it prepares the tasks. A run is led by its coordinator, not by a manager.
- **Note:** you have one vault, and notes are kept for good. Nightdokk adds no status: it shows the note's YAML properties as written. The vault has three folders: `Dictionary` (professional terms), `Discoveries` (things found outside, with a summary and what to try), and `Knowledge` (your own conclusions).
- **Project docs:** `README.md` and `docs/` are shown read only from the project's repository and never copied into the vault.
- **Inbox item:** it leaves the Inbox as a task, an issue, or a note, or it is deleted.

## 3. Principles

1. **Calm by default.** One design, light or dark, is shared across projects. Each project can have a marker color.
2. **Colour means "look here".** Bright colour is for what needs you, is ready, or failed. Running work stays quiet.
3. **Derived, not stored twice.** Stage boxes, board columns, and counters are computed from the run, so they cannot disagree.
4. **Show only what is known.** No invented prices, percentages, or states. Say "tokens only", "unavailable", "removed", or "cut off" instead.
5. **Projects are a filter first.** The header filters every page by one project or all of them.
6. **Panel to monitor, page to review.** Both use the same sections.
7. **You decide.** Approving a plan or a design is always your action. So is merging, unless you let the manager of the work approve it, and only you can let it (`manager-approval`).
8. **Every feature has its own folder,** and every shared component and state can be seen in the gallery.
9. **Gates are code.** What a run may not skip is checked by the Control Plane from facts about the current commit, never asked of an agent in a prompt.

## 4. Plan

One row is one feature, small enough for one pull request, with a result you can see. It goes all the way through: data, API, and screen. There are no feature flags: an unfinished page stays out of the navigation, and only real choices, such as sounds, are settings. The technical steps under Foundations are the exception.

- **Needs** lists what must be merged first. Everything else can be built at the same time.
- **Touches** names shared code from the table below. Two features that touch the same code get in each other's way even when neither needs the other, so build them one after another.
- **Milestone** says when a feature is needed, and the [phases](#phases) below say in which order the work goes. `mvp` is phases 0 to 3: the shortest way to give Nightdokk a task on its own repository in your words and get back a checked, reviewed, and merged pull request, with a coordinator, gates in code, your own profile, and run limits. `next` is phases 4 to 8, plus features that belong to no phase and can be taken at any time: they add what a run shows, requests and pause, the inbox, the boards with their manager, and the Sessions tab. `later` is knowledge and the rest. Build milestones in this order. A feature never needs one from a later milestone, and `npm run roadmap` reports it if it does; it does not check phases, so keep the table below in line by hand.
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
| `providers` | `adapters/providers/` |
| `sandbox` | `adapters/podman.py`, `containers/` |
| `git` | `adapters/vcs.py`, `app/branches.py` |

### Phases

The order of work. A phase is finished when its features are built; the next one starts from there. The milestone of every feature in a phase is named, because the milestone is what `npm run roadmap` checks.

| Phase | What it gives you | Features | Milestone |
|---|---|---|---|
| 1. Runs and gates | The Orchestrators tab with its runs, starting a run with a task in your words, and a run that goes through Work, Checks, Agent review, and Review by rules in code, on a fixed route and without a coordinator yet. Issues, the comments of Agent review on the pull request, limits (rounds, budget, tokens, and their settings), and how much of the machine a container uses come with it | `app-shell`, `runs-list`, `run-details`, `start-run`, `stage-loops`, `pr-create`, `pr-status`, `issues`, `independent-review`, `review-comments`, `round-limit`, `turn-recovery`, `resource-usage`, `run-budget`, `limit-settings`, `run-cancel`, `provider-config-lock` | mvp |
| 2. The coordinator | Every run gets its coordinator: it makes the task clear, keeps the plan, chooses the route, and decides what happens to each issue, with every decision on record. Orchestrator profiles and the rules and skills of each agent come with it | `coordinator`, `run-plan`, `workflow-choice`, `issue-triage`, `run-decisions`, `agent-rules`, `orchestrator-profiles` | mvp |
| 3. Results | How a run returns its work: the pull request's problems sent back to Work, the coordinator's report, your feedback, and the merge | `pr-problems`, `run-report`, `request-changes`, `merge-run` | mvp |
| 4. Run details | More tabs and information per run: activity, writing to the coordinator, proof per stage, the diff, files, the full report page, the ready list, taking a run over, numbers per step, the state of Agent review on GitHub, and what a finished run teaches | `run-activity`, `run-message`, `stage-proof`, `run-diff`, `agent-artifacts`, `run-files`, `report-page`, `ready-list`, `run-takeover`, `step-stats`, `review-status`, `run-retro` | next |
| 5. Requests and pause | Every run that needs you in one list, and pausing runs | `requests-list`, `saved-endings`, `saved-starts`, `run-pause` | next |
| 6. Inbox | Write down a thought from any page, find it, change its project, and turn it into an issue. Turning it into a task comes with the boards, and into a note with knowledge | `inbox`, `inbox-images`, `inbox-project`, `inbox-to-issue` | next |
| 7. Boards | Boards with stories and tasks, their keys, priorities, and links to runs, starting an agent on a task and planning it in its run, and the inbox turned into tasks. The boards manager, which prepares tasks with you, the inbox manager, and last the agents manager come with it. A manager you let approves finished work | `boards`, `many-boards`, `item-keys`, `task-priority`, `task-dependencies`, `roadmap-import`, `task-run-link`, `delegate-task`, `task-planning`, `plan-in-run`, `board-badges`, `inbox-to-task`, `manager-boards`, `manager-approval`, `manager-inbox`, `manager-agents` | next |
| 8. Sessions | The Worktrees tab, renamed Sessions: the sessions of managers, of the agents of runs, and those started outside Nightdokk | `sessions-tab`, `session-mirror` | next |
| 9. Knowledge | One new Obsidian vault, its notes in Nightdokk, each project's own docs beside them, the inbox turned into notes, and the knowledge manager | `vault-design`, `vault-notes`, `project-docs`, `note-editing`, `note-runs`, `inbox-to-note`, `manager-knowledge` | later |

After the inbox come the boards, then the Sessions tab, then knowledge. Inbox can turn an item into an issue from the start; `inbox-to-task` waits for the boards and `inbox-to-note` for knowledge. Running several review steps or work agents at once (`review-queue`, `parallel-work-agents`) and a limit on the size of a change (`change-size`) belong to no phase: they wait until `resource-usage` has shown what the machine can carry. Statistics and experiments come last, once runs have collected data. Features of no phase, such as the checks under Quality and the provider signals, keep their milestone and can be taken whenever their needs are met.

### Waves

A wave is the earliest moment a feature can start, not a deadline. Each milestone has its own waves and counts the earlier milestones as built. The diagrams below show why: an arrow leads to the feature that has to wait, and a dashed shape belongs to another section. A thick border marks an `mvp` feature, and grey text a `later` one.

<!-- generated:waves -->
| Milestone | Wave | Can start | Same code, so one after another |
|---|---|---|---|
| mvp | 1 | `stage-loops`, `pr-create`, `agent-rules`, `resource-usage`, `run-budget`, `provider-config-lock`, `run-cancel`, `turn-recovery` | **sessions:** `agent-rules`, `run-budget`, `run-cancel`, `turn-recovery`<br>**sandbox:** `resource-usage`, `provider-config-lock`<br>**providers:** `provider-config-lock`, `turn-recovery` |
| mvp | 2 | `coordinator`, `pr-status`, `round-limit` | **runner:** `coordinator`, `round-limit` |
| mvp | 3 | `run-plan`, `independent-review`, `workflow-choice`, `limit-settings`, `run-decisions` | **runner:** `run-plan`, `independent-review`, `workflow-choice`, `limit-settings`<br>**runs-ui:** `run-plan`, `run-decisions` |
| mvp | 4 | `issue-triage`, `review-comments`, `orchestrator-profiles` | **runner:** `issue-triage`, `review-comments`, `orchestrator-profiles` |
| mvp | 5 | `run-report`, `pr-problems` | – |
| mvp | 6 | `merge-run`, `request-changes` | **report-ui:** `merge-run`, `request-changes` |
| next | 1 | `boards`, `run-activity`, `agent-artifacts`, `saved-endings`, `inbox`, `run-diff`, `stage-proof`, `library`, `projects-page`, `speech-to-text`, `requests-list`, `load-test`, `limits-header`, `sessions-tab`, `correlated-types`, `login-broker`, `project-filter`, `run-retry`, `session-caches`, `run-timeline`, `worktree-cleanup`, `stage-columns`, `step-stats`, `review-status`, `review-queue`, `codex-signals`, `antigravity-signals`, `provider-quota`, `connection-wait`, `provider-sign-in`, `run-retro`, `local-agent-setup`, `mutation-tests`, `context-size`, `golden-scenarios`, `observability`, `auto-continue`, `migration-rollback` | **runs-ui:** `run-activity`, `stage-proof`, `sessions-tab`, `stage-columns`<br>**sessions:** `run-activity`, `agent-artifacts`, `saved-endings`, `load-test`, `run-retry`, `session-caches`, `connection-wait`, `observability`, `auto-continue`<br>**providers:** `run-activity`, `login-broker`, `codex-signals`, `antigravity-signals`, `provider-quota`, `connection-wait`, `provider-sign-in`, `context-size`<br>**shell:** `inbox`, `limits-header`, `project-filter`, `provider-sign-in`<br>**git:** `run-diff`, `worktree-cleanup`, `review-status`<br>**api:** `speech-to-text`, `correlated-types` |
| next | 2 | `task-run-link`, `saved-starts`, `run-files`, `library-versions`, `item-keys`, `task-dependencies`, `inbox-images`, `task-priority`, `task-details`, `inbox-to-task`, `project-history`, `database-access`, `projects-folder`, `chat-export`, `tool-approvals`, `session-mirror`, `many-boards`, `inbox-to-issue`, `inbox-project`, `issue-task-link` | **boards-ui:** `task-run-link`, `item-keys`, `task-dependencies`, `task-priority`, `task-details`, `many-boards`, `issue-task-link`<br>**sessions:** `saved-starts`, `database-access`, `tool-approvals`<br>**runs-ui:** `chat-export`, `tool-approvals`, `session-mirror`<br>**providers:** `tool-approvals`, `session-mirror` |
| next | 3 | `delegate-task`, `report-page`, `run-message`, `run-pause`, `ticket-parts`, `board-timeline`, `roadmap-import`, `board-badges`, `issue-keys`, `agent-evals` | **boards-ui:** `delegate-task`, `ticket-parts`, `board-timeline`, `board-badges`<br>**sessions:** `run-message`, `run-pause` |
| next | 4 | `task-planning`, `chat-inputs`, `ready-list`, `run-takeover`, `multi-answer` | – |
| next | 5 | `manager-boards`, `dictation`, `plan-in-run` | – |
| next | 6 | `manager-agents`, `manager-approval`, `manager-inbox` | – |
| later | 1 | `vault-design`, `experiments`, `skill-usage`, `pr-labels`, `remote-access`, `signed-changes`, `node-protocol`, `storage-usage`, `dictation-settings`, `parallel-work-agents`, `change-size`, `report-comparison`, `report-choices`, `report-charts`, `read-gateway`, `request-page`, `sounds`, `inbox-image-text`, `friction-issues`, `library-editing`, `pr-insights` | **lab-ui:** `experiments`, `friction-issues`<br>**shell:** `storage-usage`, `dictation-settings`, `sounds`<br>**git:** `parallel-work-agents`, `change-size`<br>**report-ui:** `report-comparison`, `report-choices`, `report-charts`, `request-page` |
| later | 2 | `vault-notes`, `experiment-reports`, `prevention`, `library-stats`, `label-stats`, `share-to-inbox`, `skill-expectations`, `automatic-updates` | **lab-ui:** `experiment-reports`, `prevention`<br>**library-ui:** `library-stats`, `skill-expectations`<br>**shell:** `share-to-inbox`, `automatic-updates` |
| later | 3 | `prevention-reports`, `inbox-to-note`, `issue-discovery`, `project-docs`, `note-editing`, `note-runs`, `manager-experiments`, `manager-knowledge` | **lab-ui:** `prevention-reports`, `manager-experiments` |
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
  subgraph s1["Runs"]
    run-cancel["run-cancel"]
    resource-usage["resource-usage"]
  end
  subgraph s2["Stages"]
    stage-loops["stage-loops"]
    round-limit["round-limit"]
    independent-review["independent-review"]
    review-comments["review-comments"]
    workflow-choice["workflow-choice"]
    orchestrator-profiles["orchestrator-profiles"]
    coordinator["coordinator"]
    run-plan["run-plan"]
    issue-triage["issue-triage"]
    run-decisions["run-decisions"]
  end
  subgraph s3["Limits and pause"]
    turn-recovery["turn-recovery"]
    run-budget["run-budget"]
    limit-settings["limit-settings"]
  end
  subgraph s4["Pull request and report"]
    pr-create["pr-create"]
    pr-status["pr-status"]
    run-report["run-report"]
    merge-run["merge-run"]
    request-changes["request-changes"]
    pr-problems["pr-problems"]
  end
  subgraph s5["Agents and skills"]
    agent-rules["agent-rules"]
  end
  stage-loops --> round-limit
  stage-loops --> independent-review
  pr-status --> independent-review
  independent-review --> review-comments
  coordinator --> workflow-choice
  workflow-choice --> orchestrator-profiles
  agent-rules --> orchestrator-profiles
  stage-loops --> coordinator
  coordinator --> run-plan
  coordinator --> issue-triage
  independent-review --> issue-triage
  run-plan --> issue-triage
  coordinator --> run-decisions
  round-limit --> limit-settings
  run-budget --> limit-settings
  pr-create --> pr-status
  issue-triage --> run-report
  pr-status --> merge-run
  run-report --> merge-run
  run-report --> request-changes
  stage-loops --> request-changes
  pr-status --> pr-problems
  stage-loops --> pr-problems
  review-comments --> pr-problems
```
<!-- /generated -->

### Foundations

`agent-artifacts` fixes the problem listed first in [known issues](./known-issues.md#fix-first).

Build `agent-artifacts` on one new module that owns a session's `/artifacts` folder. Today `app/sessions.py`, `app/stream_files.py`, `app/orchestrator_runner.py`, and `app/session_requests.py` each know part of its rules. The module knows which files in the folder are Nightdokk's own, opens a file without following symbolic links, copies the agent's files to the next step, and archives the log. The list of agent files then leaves out Nightdokk's own files without a second copy of their names. `app/retention.py` and `features/local_checks/` stay as they are.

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
| `pr-labels` | When a run ends, Nightdokk labels its pull request and keeps the labels as tags of the run | later | `pr-create` | – |
| `label-stats` | Tokens, rounds, and time per `area`, `feature`, and `lang` | later | `pr-labels` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  projects-page(["projects-page"]):::outside
  pr-create(["pr-create"]):::outside
  projects-folder["projects-folder"]
  pr-labels["pr-labels"]
  label-stats["label-stats"]
  projects-page --> projects-folder
  pr-create --> pr-labels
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
| `limits-header` | Provider limits and node health in the header. The local node's heartbeat is updated, so a stopped Podman shows | next | – | `shell` |
| `chat-inputs` | Every chat input grows with what you write, up to ten lines, then scrolls, in every browser; Enter sends and Shift+Enter starts a new line | next | `run-message` | `shell` |
| `speech-to-text` | The Control Plane turns recorded speech into text on your computer with Whisper (`large-v3-turbo` through `faster-whisper`, on macOS, Linux, and Windows). It expects the language chosen for the managers first, still detects Ukrainian, English, or both, and a hint with the project's words keeps technical terms right. While you speak it recognises the last few seconds every second or two for a preview; when you stop, it recognises the whole recording once more for the final text. If the preview is too heavy for your laptop, a smaller model makes the preview and the large one the final text. The model downloads on first use and is unloaded after a few idle minutes; nothing is installed in containers or sent to a cloud | next | – | `api` |
| `dictation` | Dictate in every chat with an agent or a manager. While you speak, the recognised words appear in grey a second or two behind you, and turn into normal text when you stop. Typing or Enter stops recording and keeps the text, and what you type goes after it; Esc throws away the recording and its grey text; the next dictation goes where the cursor is. Nothing is sent until you send it | next | `speech-to-text`, `run-message`, `chat-inputs` | `shell` |
| `storage-usage` | Settings show how much disk the clones, artifacts, inbox pictures, container images, Whisper models, and backups take, and remove old ones on your OK | later | – | `shell` |
| `remote-access` | Reach Nightdokk from outside your home network, for example over Tailscale, only after signing in; on the home network one-time links already work | later | – | `api` |
| `dictation-settings` | Choose the Whisper model and how soon it is unloaded; a Mac with Apple Silicon can use `mlx-whisper` instead, which is faster | later | `dictation` | `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  run-message(["run-message"]):::outside
  project-filter["project-filter"]
  projects-page["projects-page"]
  limits-header["limits-header"]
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
| `sessions-tab` | The Worktrees tab becomes the Sessions page. It lists sessions, not orchestrator runs, which are on Agents: those you talk to directly, such as the managers', and, under their own button, those of the agents of runs, each with its tags. You archive the first at any time, which stops a working one, as the [design](./designs/archive-sessions.md) shows; the backend for it is built. Only an archived session is closed to your messages. The second are read-only, show their role and link to their run, and the orchestrator archives them when the run is Done or Cancelled. With `session-mirror` it also lists those started outside Nightdokk. It starts no single agent job | next | – | `runs-ui` |
| `run-activity` | Live activity in the chat: each tool call with its state (running, done, failed), what it printed, commands shown as a terminal; how long the agent thought; its own task list; replies as Markdown with copyable, coloured code. Tool calls keep the provider's call id, so a result always finds its call, and a call that loads a skill keeps the skill's name, which outlives the 90 days events are kept | next | – | `runs-ui`, `sessions`, `providers` |
| `run-message` | Write to a run's coordinator at any time: it answers, and passes what you wrote on to the current work agent after its turn, or interrupts it if you say so. Files can be dropped, pasted or picked, up to 10 of 20 MB each and 50 MB in total, which raises today's limit of 25 MB in total, and a message that fails to send stays in the box | next | `run-activity`, `coordinator`, `saved-starts` | `sessions` |
| `run-cancel` | Cancel a run from its details or the list, also one that works, waits in the queue or is in Review; its container stops and its commits are still fetched. Cancelling a failed run is built in the backend (`POST /api/runs/{id}/cancel`) | mvp | – | `runs-ui`, `sessions` |
| `run-retry` | Run a failed run or step again, such as after a provider error or a crashed container, on the same branch | next | `stage-loops` | `sessions` |
| `run-takeover` | Take a run over, add commits by hand, and give it back to Checks | next | `run-pause`, `independent-review` | `sessions`, `git` |
| `session-caches` | Agents start with the project's toolchain and shared package caches (npm, uv, cargo), so a run does not download everything again | next | – | `sessions` |
| `run-files` | Open and download the files of a run | next | `agent-artifacts` | – |
| `run-diff` | Commits, changed files as a folder tree with lines added and removed, the diff per file, uncommitted changes, and whether the branch reached your repository | next | – | `git` |
| `chat-export` | Download a run's conversation as Markdown, with the commands it ran and its task lists | next | `run-activity` | `runs-ui` |
| `multi-answer` | An agent's question can accept several answers, shown as checkboxes | next | `run-message` | `runs-ui`, `providers` |
| `tool-approvals` | A session Nightdokk started can wait for your permission before a tool call: the chat shows the exact command with Allow and Deny, and a denial can carry a reason | next | `run-activity` | `runs-ui`, `sessions`, `providers` |
| `session-mirror` | The Sessions page also shows the Claude Code sessions started outside Nightdokk, such as in Claude Desktop, read-only, with their activity and a note when one waits for a permission there. Managers can read these sessions, but Nightdokk refuses any action on them: a message, a reply, a pause, or a cancel | next | `run-activity`, `sessions-tab` | `runs-ui`, `providers` |
| `resource-usage` | A run shows how much CPU and memory its working container uses now, and afterwards the peak, with the stage and the agent that caused it | mvp | – | `sandbox` |
| `run-timeline` | The main events of a run in order | next | – | – |
| `worktree-cleanup` | Archived runs leave nothing behind: their worktrees and branches are listed and removed on your OK, and one with work that is not merged or pushed, with uncommitted or untracked files, or with another worktree inside it is kept and listed with the reason | next | – | `git` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  coordinator(["coordinator"]):::outside
  saved-starts(["saved-starts"]):::outside
  stage-loops(["stage-loops"]):::outside
  run-pause(["run-pause"]):::outside
  independent-review(["independent-review"]):::outside
  agent-artifacts(["agent-artifacts"]):::outside
  sessions-tab["sessions-tab"]
  run-activity["run-activity"]
  run-message["run-message"]
  run-cancel["run-cancel"]
  run-retry["run-retry"]
  run-takeover["run-takeover"]
  session-caches["session-caches"]
  run-files["run-files"]
  run-diff["run-diff"]
  chat-export["chat-export"]
  multi-answer["multi-answer"]
  tool-approvals["tool-approvals"]
  session-mirror["session-mirror"]
  resource-usage["resource-usage"]
  run-timeline["run-timeline"]
  worktree-cleanup["worktree-cleanup"]
  run-activity --> run-message
  coordinator --> run-message
  saved-starts --> run-message
  stage-loops --> run-retry
  run-pause --> run-takeover
  independent-review --> run-takeover
  agent-artifacts --> run-files
  run-activity --> chat-export
  run-message --> multi-answer
  run-activity --> tool-approvals
  run-activity --> session-mirror
  sessions-tab --> session-mirror
  class run-cancel,resource-usage mvp
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Stages

A run that Agent review sends back twice shows three rounds with reasons, and all its commits are on one branch. These features replace the YAML graph of steps: a run's route is no longer written by hand, and `stage-loops` removes the graph, `/api/orchestrators`, and its `yaml_orchestrator` flag. A run started from a task waits for your approval, and `POST /api/orchestrators/{id}/approve` is the only way to give it, so `stage-loops` keeps a way to approve.

Build `stage-loops` on one function in `core/` that decides a run's next move: wait, start Work, ask you, finish, or fail. Today `app/orchestrator_runner.py` makes these decisions between its calls to Podman, Git, and the database. The runner first collects the facts: it checks that the step's container has stopped, fetches the branch, records the commit, and reads the verdict of the checks. The function then decides from those facts alone and calls nothing outside `core/`. The runner carries the decision out. A decision to start Work again names its reason, such as failed checks on a commit, and the runner reads the log and writes the prompt after that. The limit on how many runs work at once stays in `core/run_capacity.py`, because it depends on all runs and not on one.

Agent review is built in this order, and each feature works without the ones after it:

1. `independent-review` runs the review steps and stores what they find as issues. This is enough for a review inside Nightdokk.
2. `review-comments` shows those issues on GitHub as threads on the pull request, with replies and a summary.
3. `issue-triage` lets the coordinator decide the issues. Until then you decide them.
4. `step-stats` shows which review step is useful and what it costs, and `review-status` shows the state of the review among the checks of the pull request.

Agents only return a result: a review step its findings, the coordinator its decisions. Nightdokk creates the issues, changes their state, and writes to GitHub, so nothing depends on an agent remembering to do it.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `stage-columns` | Compare runs on the Agents page: a thin bar of the four stages under the current one, rounds used with how the last one ended, and cost with time in one column. The API returns only tokens, so it has to return the money too | next | – | `runs-ui` |
| `stage-loops` | Your feedback sends the run back to Work with the reason, and a work agent that is called again continues its own session; a failed check already does, with its log | mvp | – | `runner` |
| `round-limit` | After the maximum number of rounds the run stops and asks you. Each review step also has limits of its own, set in the profile: how many times it runs in one run, its time, and its tokens | mvp | `stage-loops` | `runner` |
| `stage-proof` | What each stage left as evidence | next | `pr-status` | `runs-ui` |
| `independent-review` | Agent review: the review steps run one after another, in the order you set, each a separate agent that reads the change and returns a verdict: no problems, or a list of findings. Nightdokk checks the verdict and logs every finding as an issue. A step that changes files, such as mutation testing, works on its own copy of the clone. A step can be limited to areas, such as `ui`, and to sizes of the change, such as `size/s`: it runs only when the run's changes match, so a cheaper review agent can take the small changes | mvp | `stage-loops`, `pr-status` | `runner` |
| `review-comments` | Every issue that Agent review finds is a thread on the pull request, at the line it is about. When the issue is fixed, or decided in a way that needs no fix, Nightdokk replies with the result and resolves the thread. When the review passes, one comment sums up all its rounds and lists what was not fixed and why | mvp | `independent-review` | `runner`, `git` |
| `workflow-choice` | The coordinator chooses the route through Work: whether Reproduce is needed, when to refactor, and which work agent gets what. Each choice is recorded with its reason, and a profile can require or forbid a work agent | mvp | `coordinator` | `runner` |
| `orchestrator-profiles` | The settings of a run are saved under a name as an orchestrator profile, as the prototype's Agent setup page does: the coordinator, the work agents, the review steps in their order with their limits, and the run's limits, each agent with its provider, model, effort, and skills. One profile is the default, and you pick one when you start or delegate a task, such as one with other providers when a limit is near. The run keeps a copy of it, so editing the profile later changes no run that already started. A profile names a model family, such as `opus`, without a version. When a run starts, each family in its copy becomes an exact version, and every step, retry and resume passes that version, also after a newer one is released. A provider can still switch to a fallback model, and the step records it. Codex and Antigravity do not report the model that ran, so for them the run records what it passed. A profile also lists the skills and MCP servers of each step, and a step gets only those and nothing from your machine: for Claude, `--mcp-config` with `--strict-mcp-config` can do this; how Codex and Antigravity do it is still to be found, so finding it comes first | mvp | `workflow-choice`, `agent-rules` | `runner`, `shell` |
| `coordinator` | Every run has a coordinator, an agent in a container of its own. It reads your task, asks until it is clear, calls the work agents, and is the run's chat. It sees the clone read-only, and its commits are never fetched. It acts only through commands of Nightdokk: start a work agent, say the work is ready, decide an issue, change the plan, ask you, and write the report | mvp | `stage-loops` | `runner`, `sessions` |
| `run-plan` | A run keeps the task's plan in versions: what to do, when it is done, and what is out of scope. The coordinator writes it with you when your task is short, and the run shows the current version and its history | mvp | `coordinator` | `runner`, `runs-ui` |
| `issue-triage` | The coordinator decides what happens to each issue: its priority, its tags, whether it was useful, and one decision from a fixed list with a reason. It can dismiss any issue a review step logged, and asks you only when it cannot decide. After the work it names the issues that each commit fixes | mvp | `coordinator`, `independent-review`, `run-plan` | `runner` |
| `run-decisions` | A Decisions tab in the run lists what the coordinator decided, in order, each with its reason and a link to what it is about: the route, a change of the plan, an issue, a question to you, or a note it wants to keep | mvp | `coordinator` | `runs-ui` |
| `step-stats` | Time, tokens, loops, and issues per work agent and review step and per version of it, with the share of a review step's issues that were useful, the cost of one useful issue, and the reviews that found nothing | next | `orchestrator-profiles`, `issue-triage` | – |
| `review-status` | The pull request shows `Agent review` among its checks on GitHub: yellow until the review of the last commit is finished, green when it passed, and red only when it could not finish, such as when a review step crashed or ran out of its time or tokens | next | `review-comments` | `git` |
| `review-queue` | Several review steps run at once, up to a number you set | next | `independent-review`, `resource-usage` | `runner` |
| `parallel-work-agents` | The coordinator runs several work agents at once, each on its own copy of the clone, up to a hard limit of the profile. Nightdokk joins their commits on the run's branch, and a conflict goes back to the coordinator | later | `coordinator`, `resource-usage` | `runner`, `git` |
| `change-size` | A check counts the changes that matter, leaving out renames, formatting, generated files, and one pattern replaced in many places, and a change that is too large does not pass Checks. How to count the last kind is still to be found | later | `pr-status` | `git` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  pr-status(["pr-status"]):::outside
  agent-rules(["agent-rules"]):::outside
  resource-usage(["resource-usage"]):::outside
  stage-columns["stage-columns"]
  stage-loops["stage-loops"]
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
  review-queue["review-queue"]
  parallel-work-agents["parallel-work-agents"]
  change-size["change-size"]
  stage-loops --> round-limit
  pr-status --> stage-proof
  stage-loops --> independent-review
  pr-status --> independent-review
  independent-review --> review-comments
  coordinator --> workflow-choice
  workflow-choice --> orchestrator-profiles
  agent-rules --> orchestrator-profiles
  stage-loops --> coordinator
  coordinator --> run-plan
  coordinator --> issue-triage
  independent-review --> issue-triage
  run-plan --> issue-triage
  coordinator --> run-decisions
  orchestrator-profiles --> step-stats
  issue-triage --> step-stats
  review-comments --> review-status
  independent-review --> review-queue
  resource-usage --> review-queue
  coordinator --> parallel-work-agents
  resource-usage --> parallel-work-agents
  pr-status --> change-size
  class stage-loops,round-limit,independent-review,review-comments,workflow-choice,orchestrator-profiles,coordinator,run-plan,issue-triage,run-decisions mvp
  class parallel-work-agents,change-size later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Limits and pause

Each stop reason can be triggered in a test and continued from the app.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `codex-signals` | Questions and usage limits from Codex are recognised | next | – | `providers` |
| `antigravity-signals` | Questions and usage limits from Antigravity are recognised | next | – | `providers` |
| `provider-quota` | The remaining 5h/7d limit before it is hit, where a provider reports it | next | – | `providers` |
| `turn-recovery` | A failed turn is retried, continued, or asks you, depending on why it failed, and a usage limit resumes reliably | mvp | – | `sessions`, `providers` |
| `connection-wait` | An agent that cannot reach its AI, such as after the computer slept, waits instead of failing and continues by itself, as the [design](./designs/after-sleep.md) says. Codex already reconnects by itself while its container runs | next | – | `sessions`, `providers` |
| `provider-sign-in` | Settings show whether each provider and account is signed in, and lead you through signing in again after a sign-in stop | next | – | `providers`, `shell` |
| `run-pause` | Pause a run and continue from its last finished turn. One button stops every run at its next safe point, and another resumes them all | next | `saved-starts` | `sessions` |
| `run-budget` | A dollar limit for providers that report a price, a token limit for the others, and a time limit per run | mvp | – | `sessions` |
| `limit-settings` | Settings set what a new run starts with, as the prototype's Settings page does: rounds per run, budget per run in dollars for providers that report a price, tokens per run for those that report only tokens, and a time limit. A run that reaches one stops and asks you: one more round, a budget one step higher, more time, or stop | mvp | `round-limit`, `run-budget` | `runner`, `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  saved-starts(["saved-starts"]):::outside
  round-limit(["round-limit"]):::outside
  codex-signals["codex-signals"]
  antigravity-signals["antigravity-signals"]
  provider-quota["provider-quota"]
  turn-recovery["turn-recovery"]
  connection-wait["connection-wait"]
  provider-sign-in["provider-sign-in"]
  run-pause["run-pause"]
  run-budget["run-budget"]
  limit-settings["limit-settings"]
  saved-starts --> run-pause
  round-limit --> limit-settings
  run-budget --> limit-settings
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
| `pr-create` | After Work, the run pushes its branch and opens a pull request with a Conventional Commits title, so CI runs before the agent review. It is not a draft, because CI may skip drafts. Each later round pushes to the same pull request. The Control Plane checks its GitHub token and scopes first and says what is missing | mvp | – | `git` |
| `pr-status` | Checks: the run waits for green CI, no conflict, and no unresolved comment on its pull request, read within GitHub's rate limit and shown next to the run. This replaces the check set that Nightdokk runs in a container today (`features/local_checks/`) | mvp | `pr-create` | – |
| `run-report` | The coordinator writes the run's report in the form that suits the task, with pictures or structured text: what was done, the proof, what differs from the plan, and what it decided for you, the dismissed issues first | mvp | `issue-triage` | `report-ui` |
| `report-page` | A full page with the coordinator's report, criteria, proof, issues, effort, diff, and files | next | `run-report`, `run-files`, `run-diff`, `stage-proof` | `report-ui` |
| `merge-run` | Approve in the report, and Nightdokk merges the pull request itself, with no agent; while there is a conflict, you can send it to be fixed but not approve | mvp | `pr-status`, `run-report` | `report-ui` |
| `request-changes` | Your feedback on the report starts a new round. The coordinator asks you what is unclear, decides what to do, and logs issues that say why the run did not get it right the first time | mvp | `run-report`, `stage-loops` | `report-ui`, `runner` |
| `pr-problems` | A failed check, a merge conflict, and unresolved comments send the run back to Work by themselves, also after Checks passed. While the run waits for your review, a failed check and comments still do, but a conflict waits until you press Fix conflict or request changes, so runs that wait together are not redone after each merge. Your review on GitHub starts work too: you leave comments, and the work starts. Each comment becomes an issue that the coordinator decides; its decision is posted as a reply and the thread is resolved, as in `review-comments`. If you reopen a thread of Agent review or write in it, its issue goes back to Work. Before a work agent resolves a conflict, the Control Plane fetches the newest base branch into its clone | mvp | `pr-status`, `stage-loops`, `review-comments` | `runner` |
| `report-comparison` | Before and after screenshots in the report | later | `report-page` | `report-ui` |
| `report-choices` | Choose between visual proposals in the report | later | `report-page` | `report-ui` |
| `report-charts` | Measured results before and after a change | later | `report-page` | `report-ui` |
| `read-gateway` | An agent reads GitHub and CI through typed tools of Nightdokk, without a token, and what they return is marked as data, never as instructions | later | `pr-status` | `sessions` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  issue-triage(["issue-triage"]):::outside
  run-files(["run-files"]):::outside
  run-diff(["run-diff"]):::outside
  stage-proof(["stage-proof"]):::outside
  stage-loops(["stage-loops"]):::outside
  review-comments(["review-comments"]):::outside
  pr-create["pr-create"]
  pr-status["pr-status"]
  run-report["run-report"]
  report-page["report-page"]
  merge-run["merge-run"]
  request-changes["request-changes"]
  pr-problems["pr-problems"]
  report-comparison["report-comparison"]
  report-choices["report-choices"]
  report-charts["report-charts"]
  read-gateway["read-gateway"]
  pr-create --> pr-status
  issue-triage --> run-report
  run-report --> report-page
  run-files --> report-page
  run-diff --> report-page
  stage-proof --> report-page
  pr-status --> merge-run
  run-report --> merge-run
  run-report --> request-changes
  stage-loops --> request-changes
  pr-status --> pr-problems
  stage-loops --> pr-problems
  review-comments --> pr-problems
  report-page --> report-comparison
  report-page --> report-choices
  report-page --> report-charts
  pr-status --> read-gateway
  class pr-create,pr-status,run-report,merge-run,request-changes,pr-problems mvp
  class report-comparison,report-choices,report-charts,read-gateway later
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
| `ready-list` | Every run whose pull request can be merged | next | `pr-status`, `report-page` | – |
| `sounds` | One sound for a new request, a ready run, or a low limit | later | `requests-list`, `ready-list`, `limits-header` | `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  report-page(["report-page"]):::outside
  pr-status(["pr-status"]):::outside
  limits-header(["limits-header"]):::outside
  requests-list["requests-list"]
  request-page["request-page"]
  ready-list["ready-list"]
  sounds["sounds"]
  requests-list --> request-page
  report-page --> request-page
  pr-status --> ready-list
  report-page --> ready-list
  requests-list --> sounds
  ready-list --> sounds
  limits-header --> sounds
  class request-page,sounds later
  classDef outside stroke-dasharray: 4 4
  classDef mvp stroke-width:3px
  classDef later color:#888
```
<!-- /generated -->

### Boards

You start an agent's task, its coordinator plans it with you in the chat of the run, and the card moves by itself.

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
| `delegate-task` | Each task that nobody has started says who does it: you or an agent. The boards manager sets it when it creates the task, and you can change it on the card. Starting an agent's task opens a run with the profile you pick, and its coordinator plans the task with you before the work | next | `task-run-link`, `run-plan` | `boards-ui` |
| `task-planning` | Starting an agent's task opens its run. The coordinator asks its questions in the run's chat and writes the plan: what to do and what is out of scope. The work starts after you approve the plan | next | `delegate-task` | `boards-ui` |
| `plan-in-run` | The task's card shows the plan's current version, as the run's coordinator changed it, with the reasons | next | `task-planning` | `runs-ui` |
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

### Inbox

A converted item leaves the Inbox and links to what it became.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `inbox` | Write down a thought from any page and find it in the Inbox | next | – | `shell` |
| `inbox-to-task` | Turn an item into a task | next | `inbox`, `boards` | – |
| `inbox-to-note` | Turn an item into a new note in `Discoveries` or `Knowledge`; it comes with knowledge | later | `inbox`, `vault-notes` | – |
| `inbox-to-issue` | Turn an item into an issue | next | `inbox` | – |
| `inbox-images` | Paste, drop or pick pictures into the capture box; the item shows them and passes them on to the note, task or issue | next | `inbox` | `shell` |
| `inbox-project` | Change an item's project from its card, after a hurried capture | next | `inbox` | – |
| `inbox-image-text` | Text in a captured picture is read on your computer, so the item can be found and titled | later | `inbox-images` | – |
| `share-to-inbox` | Save to the Inbox from the browser or phone share menu, without opening Nightdokk | later | `inbox-images`, `remote-access` | `shell` |

<!-- generated:diagram -->
```mermaid
flowchart LR
  boards(["boards"]):::outside
  vault-notes(["vault-notes"]):::outside
  remote-access(["remote-access"]):::outside
  inbox["inbox"]
  inbox-to-task["inbox-to-task"]
  inbox-to-note["inbox-to-note"]
  inbox-to-issue["inbox-to-issue"]
  inbox-images["inbox-images"]
  inbox-project["inbox-project"]
  inbox-image-text["inbox-image-text"]
  share-to-inbox["share-to-inbox"]
  inbox --> inbox-to-task
  boards --> inbox-to-task
  inbox --> inbox-to-note
  vault-notes --> inbox-to-note
  inbox --> inbox-to-issue
  inbox --> inbox-images
  inbox --> inbox-project
  inbox-images --> inbox-image-text
  inbox-images --> share-to-inbox
  remote-access --> share-to-inbox
  class inbox-to-note,inbox-image-text,share-to-inbox later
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
| `run-retro` | After a run is approved, its coordinator goes through the run's issues and records for each why the process let it happen, tied to the agent, the step, and its version | next | `issue-triage`, `merge-run` | `lab-ui` |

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

### Knowledge

The vault is yours, as you keep it in Obsidian: a note created there appears here, and Nightdokk changes nothing you did not ask for. In Nightdokk its notes are read as they are, and only tags are edited. A note about a project carries a tag named after the project. The docs of each project are shown under the vault, from the project's repository.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `vault-design` | One new Obsidian vault outside every repository, and a setting with its path. Three folders only: `Dictionary`, `Discoveries` (filled by Obsidian Web Clipper), and `Knowledge`; no numbered or project folders, and no scripts or schemas inside. Every note has `tags`, `created`, and `updated`; a discovery also keeps the properties of the AI-Lab vault (`source_type` such as video or article, `author`, `link`, …). Links are Markdown links with readable text, `[text](./File.md)`, not `[[...]]`. The terms and their links come from the "AI Dictionary" vault and the discoveries from "AI-Lab"; hypotheses, insights, and experiments stay out, because Nightdokk has its own for them. The theme `AI Lab theme.css` and the same 11 community plugins are kept, with Supercharged Links and the hidden-properties snippet adjusted to the new folders | later | – | – |
| `vault-notes` | Read the notes of the vault: `Dictionary`, `Discoveries`, and `Knowledge` in alphabetical order, each folder with its own icon in the Nightdokk tree, which folds, in a narrow panel you can hide; a search by title, alias, or `tag:name`; each note's properties as written, its tags and dates under the title; a Markdown link between notes opens the other note in Nightdokk, and an external link opens normally; and an "Open in Obsidian" button | later | `vault-design` | – |
| `project-docs` | Under the vault, one entry per project with the project's colour dot, showing that project's Markdown documentation straight from its repository, read only: `README.md` as the project's home page and the files of `docs/` beside it, with links between them. Nothing is copied: the docs change only in the project, through pull requests | later | `vault-notes`, `projects-page` | – |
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

Day totals add up to the project total, which matches `token_usage`. It reads existing data and adds no tables.

| Feature | What you get | Milestone | Needs | Touches |
|---|---|---|---|---|
| `project-history` | What happened in a project by day, with agents and tokens | next | `projects-page`, `pr-status` | – |
| `pr-insights` | The Overview tab of Statistics charts merged pull requests and the median time to merge, by day, week, or month | later | `project-history`, `merge-run` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  projects-page(["projects-page"]):::outside
  pr-status(["pr-status"]):::outside
  merge-run(["merge-run"]):::outside
  project-history["project-history"]
  pr-insights["pr-insights"]
  projects-page --> project-history
  pr-status --> project-history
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
| `manager-agents` | The agents manager, a chat on the Orchestrators tab and the last of the managers to build. It plans a run with you in conversation and fills in the Create new form (profile, task, and limits) for you to review and start; it never starts the run itself. What happens inside a run is the coordinator's work, not a manager's | next | `manager-boards`, `orchestrator-profiles`, `limit-settings` | `runs-ui` |
| `manager-boards` | The boards manager, the first manager and the one that matters most: a chat that organises boards, splits work into tasks, and says who does each one: you or an agent. The plan of an agent's task is written later, by the coordinator of its run | next | `delegate-task`, `task-planning` | `boards-ui` |
| `manager-approval` | For each manager you choose who approves the finished work of its tasks: always you, the manager with the risky runs left to you and the reason (Auto), or always the manager. A new manager starts with Auto. The list of finished runs names who approved each one | next | `manager-boards`, `merge-run`, `request-changes` | `report-ui` |
| `manager-inbox` | A chat that sorts the Inbox into boards and tasks | next | `manager-boards`, `inbox-to-task` | – |
| `manager-experiments` | A chat that creates experiments and explains their reports | later | `manager-boards`, `experiment-reports` | `lab-ui` |
| `manager-prevention` | A chat that explains repeated issues | later | `manager-boards`, `prevention-reports` | `lab-ui` |
| `manager-knowledge` | A chat on the Knowledge page that summarizes a discovery, suggests links to notes and Dictionary terms, and tags you already use. It edits notes only later and only on request, with its own skills | later | `manager-boards`, `vault-notes` | – |

<!-- generated:diagram -->
```mermaid
flowchart LR
  orchestrator-profiles(["orchestrator-profiles"]):::outside
  limit-settings(["limit-settings"]):::outside
  delegate-task(["delegate-task"]):::outside
  task-planning(["task-planning"]):::outside
  merge-run(["merge-run"]):::outside
  request-changes(["request-changes"]):::outside
  inbox-to-task(["inbox-to-task"]):::outside
  experiment-reports(["experiment-reports"]):::outside
  prevention-reports(["prevention-reports"]):::outside
  vault-notes(["vault-notes"]):::outside
  manager-agents["manager-agents"]
  manager-boards["manager-boards"]
  manager-approval["manager-approval"]
  manager-inbox["manager-inbox"]
  manager-experiments["manager-experiments"]
  manager-prevention["manager-prevention"]
  manager-knowledge["manager-knowledge"]
  manager-boards --> manager-agents
  orchestrator-profiles --> manager-agents
  limit-settings --> manager-agents
  delegate-task --> manager-boards
  task-planning --> manager-boards
  manager-boards --> manager-approval
  merge-run --> manager-approval
  request-changes --> manager-approval
  manager-boards --> manager-inbox
  inbox-to-task --> manager-inbox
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
| `migration-rollback` | Every new migration has a rollback. If a new version changed the database and then does not start, Nightdokk undoes the change by itself and starts the version from before the update | next | `stage-loops` | – |
| `signed-changes` | Your computer signs each pull request before its merge, and an update shows a warning for a change in `main` without a valid signature | later | – | – |
| `automatic-updates` | Simple new versions are installed by themselves. A setting turns this off, and the button **Update and reload** stays | later | `signed-changes` | `shell` |

**Why `migration-rollback` waits for `stage-loops`.** `stage-loops` removes the YAML graph and changes how a run is stored. Until then the old structure can simply be dropped, and a rollback for it would be work for data that nobody keeps. Waiting costs nothing, because migrations merged earlier never need a rollback. Build it before you use Nightdokk every day: from then on the data matters, and you may update from a tablet, away from the computer. Until it is built, the database is [restored by hand](./development.md#restoring-the-database-after-an-update).

**Why a rollback and not a copy.** Putting back a copy of the whole database loses everything saved since, and gives a device you disconnected its access back. A rollback changes only what the migration changed.

**How an update uses it:**

1. The update makes two equal copies of your database. It migrates one, rolls it back, and compares it with the other. If they differ, the update stops, and the real database was never touched.
2. It migrates that copy again and tries the new version on it, as it does today.
3. After the switch, the new version migrates the real database. If it does not start, Nightdokk stops it, runs the rollbacks of this update in reverse order in one transaction, and starts the version from before the update.
4. The old version does not have the new migrations, so the rollbacks come from the new version. A command of their own runs them, without the code that has just failed.
5. Once the new version has answered, nothing is rolled back by itself, because more and more new data would be lost.

**Tests in CI**, for every migration that a pull request adds:

1. **It has a rollback.** A missing one fails and names the file.
2. **Nothing is lost.** Two equal databases with test data: migrate one, roll it back, and compare structure and data. Several migrations also run together, and their rollbacks in reverse order. The test data has different values in every table and column, and a test names a table or column that has none, because a loss there would stay unseen.
3. **Data written after the migration survives.** Two empty databases: one is migrated and used by the new version, the other is used by the version in `main`. Both get the same commands, and after the rollback both hold the same data.
4. **Values the old version does not know**, such as a new state: the new version writes them, the rollback replaces them, and the old version opens the database.

**The same input for both versions in test 3.** The commands, such as create a project, start a session, or connect a device, and the recorded output of the agents are in one file. The test takes it from `main`, never from the pull request, and sets the time and the ids. Each version stores the commands with its own code. A pull request adds the commands for its new feature to the file; only its own version runs them, and the next pull request compares them too. A change in how the same input is stored goes in a pull request without a migration.

**Migrations that lose data**, such as dropping a column that is in use or joining two states into one, fail test 2. Keep the old column, or show the old value under a new name in the code. If neither works, you decide about that one migration: the page then says before the update that it cannot be undone by itself. Moving to Postgres (`database-access`) needs a plan of its own.

**Ideas for `automatic-updates`.** Not decided yet.

- The setting has three values: off, only simple changes, and all. The last one also installs migrations, so it waits for `migration-rollback`.
- `main` can change dozens of times a day, so several changes are installed together, at most once in a few hours.
- An update must first know what kind of change it brings:

| Change | Installed | What you see |
|---|---|---|
| Only the page | By itself | Nothing is blocked. The page offers to load the new version |
| Other code | By itself | The page stays open and agents keep working. For a short time nothing can be sent |
| A migration | By itself, with the value "all", if it can be undone. Otherwise only by you | The same, for longer. If the new version does not start, the wait includes the rollback |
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
  stage-loops(["stage-loops"]):::outside
  observability["observability"]
  auto-continue["auto-continue"]
  migration-rollback["migration-rollback"]
  signed-changes["signed-changes"]
  automatic-updates["automatic-updates"]
  stage-loops --> migration-rollback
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
| `provider-quota` | The header shows the provider's own number, or "unavailable" |
| `orchestrator-profiles` | A profile saved with its coordinator, work agents, review steps, and skills is picked when a run starts, and the run keeps its copy: editing the profile afterwards changes the run's recorded settings in no way, and a restart keeps both. A step that starts or resumes after a newer version of a family is released still gets the version the run started with. A step whose profile lists no MCP server starts with none, even if your own settings define some, in all three providers. A profile can turn the provider's web tools on, and without that they stay off |
| `stage-loops` | Tests of the deciding function cover every next move and every reason to return to Work, without Git, Podman, or a database. After your feedback and after a failed check, the work agent continues its own session and gets the reason. If Nightdokk stops at any point of a move, the restart starts no second work agent for it and counts no extra round. A run starts and finishes with no YAML graph. A run that waits for your approval can still be approved |
| `coordinator` | A test shows that a commit made in the coordinator's container never reaches the run's branch. Its instructions tell it to write down at once what matters, in the plan, a decision, or an issue. It continues one conversation from turn to turn; only after a crash or a lost session does it start again from the plan, the decisions, the open issues, and the last work agent's result. Its tokens are shown per run. Each command has an id that the sender makes, and the same id sent again returns the first answer, so a retry starts no second work agent. The Control Plane decides which commands exist and which run they act on; nothing the agent writes in its container adds one |
| `run-plan` | The first version is kept, each change is a new version with its reason, a work agent gets the current version read-only, and only the coordinator's command changes it |
| `issue-triage` | Review does not open while an issue has no decision, or is decided as fix now and not fixed. Nightdokk gives the coordinator the list of open issues and returns the ones it left out; after 3 attempts the run stops and asks you. A decision without a reason, and a fix whose commit is not in the pull request, are refused with the cause. An issue decided as out of plan offers a new task. The report lists the dismissed issues |
| `turn-recovery` | Tests cover each class: a transient error is retried up to 3 times with a growing delay, a turn limit continues once, a model refusal asks you, and a 429 is a usage limit while a 503 is not. A usage limit resumes at the latest of its reset times, or after 5 hours and 1 minute if none is known, never twice for the same reset, and fails the run after the second hold in one round |
| `connection-wait` | A lost connection of Claude, Codex, and Antigravity puts a session or a step of a run in a wait without a time limit, and the API gives the reason. The same conversation continues only after the connection has held for one minute, also after a usage limit. A cancel and an archive work while it waits |
| `round-limit` | Loops from Checks, Agent review, and your feedback are counted separately. A review step that reached its own limit does not run again in that run. Continuing gives back the round that was refused. Two rounds in a row that close no issue, fix no check, and resolve no conflict stop the run |
| `run-budget` | Time counts only while the run works, not while it waits for you, CI, a provider limit, or a free slot. A soft alert offers to continue, split, or trim the task before the hard limit, which goes with every turn. A limit the provider cannot enforce, such as dollars for one that reports only tokens, is refused at start |
| `saved-endings` | You can write to an agent again after it ended its answer, failed or was cancelled, but not after its session was archived |
| `saved-starts` | Tests stop Nightdokk at every step of a start and a reply. After the restart the agent never gets the message twice, and a message that did not reach it is sent or the session shows why not. Two sessions get replies at the same time |
| `provider-config-lock` | In a real session of Claude and of Codex, an agent writes settings, a hook, and an MCP server into its state volume, and the next session of that provider loads none of them. A session finds its own conversation after a resume and none of another session. Signing in and refreshing the token still work |
| `login-broker` | A search of the whole container finds no token of a provider that uses the broker. The token is added only over HTTPS, only for the provider's hosts and the paths its CLI needs, and a request to any other place gets none. An expired token is refreshed without a sign-in. A provider that cannot use the broker is named in Settings, with the advice to use a separate account. An agent can still use up the subscription, which `run-budget` limits |
| `run-pause` | Stop all uses up no round, and resume all continues only the runs it stopped. A run is shown as paused only after its container has stopped. If the stop is not confirmed, the run says so, you can try again, and no agent starts in it |
| `stage-proof` | An agent's claim that the tests passed is checked against the pull request's CI |
| `independent-review` | A review names the commit it read, and a new commit cancels it. The review rules come from the base branch, and no review step can change the run's clone. From the second round on, a step also gets the issues already decided, so it does not raise them again. If a fix did not work, the step returns that same issue, which is then open again, and logs no new one. Each issue names the step that found it. The areas and the size are worked out before each Agent review from all changes of the run, by the project's own rules, as the `area` and `size` labels are. A step that no area or size calls for is recorded as skipped with the reason and does not hold the gate. When the project sets no areas, a step's areas do not limit it, and when no step would run, every step that is on runs, so no change passes unread. Every step ends with one result: no problems, findings, skipped, or could not finish. An empty answer never counts as no problems, and a step that could not finish stops the run and asks you. A verdict in the wrong form, or with a file or line that does not exist in the commit, goes back to the same session with the exact mistakes, and nothing of it is logged until all of it is valid; after 3 attempts the step could not finish. Each finding says whether the change is wrong, whether something was forgotten, or whether the problem was there before, and names the place of the problem and the part of the change it relates to. For something forgotten, such as a fix made in 3 places out of 5, one finding lists all the forgotten places |
| `review-comments` | Only Nightdokk writes to GitHub, and a review step has no token. The findings of a round are published together, after its last step. Every finding becomes a thread that can be resolved, also when its place is not in the diff: the thread is then at the related line of the change, or on a changed file when there is no such line, and its text links to the real place. Nightdokk adds a hidden mark to every comment, with the ids of the issue and the run, the round, and the step, and to every reply also the result and the commit. By the mark it tells its own comments from yours, which come from the same account, and trusts it only if it wrote that comment. An issue that waits for your decision keeps its thread open. The open threads of Agent review do not fail Checks and do not count as a second loop. The summary appears only when the review passed, and a later review of the same pull request updates it. While GitHub cannot be reached, the issues are decided and fixed as usual, and the comments are sent later, none of them twice. If Nightdokk stops after GitHub took a comment and before the database saved it, the next start finds the comment by its account and by the mark of a comment that was still to be sent, and saves it instead of sending it again. Only then does a mark count without a saved comment |
| `review-status` | The status belongs to one commit, so a new commit starts yellow. Nightdokk sets it from its own records and never reads it: a green status set by someone else opens nothing. Checks do not wait for it. The GitHub token check of `pr-create` includes the permission to write statuses |
| `step-stats` | Every number comes from Nightdokk's database, never from the text of comments. Whether an issue was fixed and whether it was useful are two numbers. Verdicts returned for a wrong form are counted per step and model |
| `resource-usage` | The numbers come from Podman, per container, and a container that has exited keeps its peak |
| `pr-create` | A secret scan (gitleaks) of exactly the commits about to be pushed stops the push on a finding. Running it again finds the existing pull request and replaces its comments in place. A run with no change ends as done with "no change needed" and opens none |
| `pr-status` | Checks are read only for the pushed commit, and "no CI configured" and a check that never reports are shown as such, never as passed. No agent review starts before the three conditions hold for that commit, and no command of the coordinator skips them. A pull request is read in full at least every 5 minutes, also when GitHub's quick check reports no change, because that check can miss a commit status or a resolved thread. While GitHub is still working out whether there is a conflict, the answer is unknown: it opens no gate and sends nothing back to Work. While GitHub cannot be reached, the last answer is shown with its time and opens no gate. If the branch has a commit that Nightdokk did not push and you have not taken the run over, the run stops and asks you whether to take it in, and Nightdokk never force-pushes over it |
| `pr-problems` | A failed check is classed as the branch's, transient, or external: the first goes back to Work, the second is rerun once, and the third asks you. A conflict and the comments found together make one loop, and at the round limit the run stops and asks you. When comments, a failed check, or your changes send a ready run back to Work, its conflict is resolved in the same loop. Fix conflict is not an approval: the resolved commit goes through Checks and Agent review again, and the run comes back to you with a summary of what changed since your review. The agent asks you when both sides changed the same behavior and the task does not say which one to keep. Only comments by people who can write to the repository, and by review bots the project names, start work, and Nightdokk's own comments never do; on a public repository anyone can comment, and a comment reaches an agent as data. Checks that cannot start because the GitHub Actions minutes ran out are external: Nightdokk asks you whether to wait or to continue this run without CI, and the coordinator cannot answer for you |
| `merge-run` | Nothing merges before the commit that passed the gates is approved, by you or, with `manager-approval`, by a manager you let. A pull request merged or closed on GitHub ends its run and leaves Ready. A conflict that appears as you approve stops the merge, and the run stays ready. If the merged commit is not the reviewed one, the run says so and does not count as done. Nightdokk names the approved commit in its merge request, so GitHub refuses the merge when the branch has a newer one. If Nightdokk stops during a merge, it reads the pull request before it tries again |
| `run-takeover` | Commits you add are in the branch the gates read, and no agent writes while the run is yours |
| `run-message` | A message is saved before it is passed on, and you can change or withdraw it until then. A pause keeps the messages that wait, and continuing passes them on in order. When the run is cancelled or ends, they stay in the chat, marked as not delivered |
| `manager-approval` | Only you change the setting, and a manager has no command for it. A run without a manager waits for you. A manager approves the commit that passed the gates, never while a check fails or the change conflicts. Of your decision and the manager's, the first counts. A new position counts at once, also for runs that wait: after a change to Always you no manager merges, also one that is checking. What is merged stays merged |
| `tool-approvals` | An answer counts for one request, by its id, and a second answer is refused. Only you can answer: the coordinator and the managers have no command for it. A request lives as long as its container. After Nightdokk restarts it is shown again if the container still waits, and a pause, a cancel, or the end of the container closes it as expired |
| `worktree-cleanup` | Tests cover a worktree with each kind of work that must be kept. A check that fails, such as Git not answering, also keeps it |
| `task-planning` | An approval is bound to a hash of the plan and settings, so a change cancels it, and it expires. The button works only 2 seconds after it appears |
| `auto-continue` | The agent is told to check whether its commit, push, or `gh` call already happened. More than 3 continuations in 5 minutes stop the run as `stalled`, and a planned restart does not count |
| `migration-rollback` | The four tests run for every pull request that adds a migration, and each fails on a migration made to break it. A version that migrates a real database and then does not start is undone without anyone at the computer: the old version runs, and what was saved before the update is there. A power cut during the rollback leaves it done or not begun, and the next start finishes it. With a full disk nothing is lost, and it is tried again. A device disconnected during the update stays disconnected |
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
| [T3 Code](https://github.com/pingdotgg/t3code) | `coordinator`, `saved-starts` | One lock per conversation, command ids, and what happens to unfinished actions after a restart |
| [Omnigent](https://github.com/omnigent-ai/omnigent) | `coordinator`, `login-broker` | Commands from a sandbox, and the proxy that adds the token |
| [Agent Orchestrator](https://github.com/OrchestratorInc/agent-orchestrator) | `pr-status`, `pr-problems` | How often it reads GitHub, and how it avoids sending the same problem twice |
| [Paseo](https://github.com/getpaseo/paseo) | `run-message`, `run-pause`, `tool-approvals` | Messages that wait, and a stop that is not confirmed |

### Later
- **More machines:** run the Control Plane around the clock on a Linux host, reached for example over Tailscale, with several execution nodes: a laptop, a Linux server, and a Linux GPU machine. A small agent on each node implements the same `ExecutionNodePort` over HTTP/WebSocket, with a heartbeat. This includes GPU passthrough.
- **Off-machine backups:** copy database backups, configuration, and artifacts one way to the main laptop.
- Screenshots of every round with comparison in the report. Depends on decision 3.
- Not scheduled: raising a run's limit from the details, separate logs per attempt, global search, keyboard navigation.

## 5. Decisions

**Made**

- Work is followed by two gates: Checks, where Nightdokk waits for the pull request, and Agent review. Code enforces both, and the coordinator has no command that passes one.
- A run is led by its coordinator, which answers for the result. It chooses the route through Work and decides what happens to each issue, with a reason on record. It never changes code or commits: it writes the plan and the report, which are outside the repository, and does the rest through commands of Nightdokk. A change to the repository's documentation is a work agent's work.
- The coordinator, each work agent, and each review step is a session of its own in a container of its own, so each can have another provider, its own limits, and its own numbers. In a run one of them works at a time, in one clone, until `review-queue` and `parallel-work-agents`.
- The coordinator continues one conversation and writes down at once what matters. Its records are there so nothing is lost, not to replace the conversation: it starts again from them only after a crash or a lost session. The provider's compaction is not triggered by a timer.
- Nightdokk starts no single agent. You work with an orchestrator run or with a manager; a session you start in a provider's own app is shown read-only (`session-mirror`).
- An issue is one thing, whether a review step, a check, the coordinator, or your feedback logged it. There are no separate findings.
- Nightdokk's database is the source for issues, their state, and all statistics. The threads on GitHub are a copy to read and to answer in, so a review also works while GitHub is down. Only Nightdokk's code writes them, never an agent.
- Agent review never approves a pull request on GitHub: approving happens in Nightdokk, and GitHub does not let an account approve its own pull request.
- You pick the orchestrator profile when you start or delegate a task.
- Nightdokk does not check a work agent's handoff by code yet: the coordinator decides whether the work was done.
- A loop counts only when a stage or your review sends the run back. Your answer to a question does not.
- Limits are in dollars where the provider reports a price, otherwise in tokens.
- Every action outside the database, such as a push or a merge, has a rule for the case that Nightdokk stops in the middle. An action that is safe to repeat, such as a push or stopping a container, is repeated. Opening a pull request, a comment, a merge, and rerunning a check first look on GitHub whether it already happened. If that cannot be found out, the run asks you.
- Only you answer a request for permission, never the coordinator or a manager.
- One branch per run, across all stages.
- Sounds are generated by the app; there are no sound files.
- One priority scale, P0 to P4, for tasks and issues.
- Only P0 is red; an open P1 is amber, and the rest is grey.
- A project's key prefix never changes after the project is created, because its keys are quoted in pull requests and notes.
- A task may wait for a task on another board of the same project, but never for one of another project.
- Inside a board column, tasks go by priority. Among tasks of the same priority, one whose agent needs you comes first.
- Ready fills itself: a task that nobody has started is in Ready when every task it waits for is done, and in Waiting otherwise. You cannot drag a task between the two.
- The Control Plane stays in Python. A program on a remote node may be written in Rust or Go, because the protocol between them, the API and event types, and the SQL migrations do not depend on a language.
- SQLite stays until `load-test` shows a limit. Storage is behind repository ports, so it can be replaced.
- The sidebar shows the pages of daily work and Agents & Skills in one flat list without groups. The Map groups all pages into families: Knowledge with Inbox and Designs; Agents with Sessions; Projects with Boards; Statistics with Blind test; Issues with Prevention and Experiments; Setup with Agent setup, Agents & Skills and Settings.
- Sessions Nightdokk started can ask for permission before a tool call; you allow or deny that one call in Nightdokk, by its id, and a denial can carry a reason the agent reads. Orchestrator steps in containers run without asking by default, because the container is the boundary.
- Sessions Nightdokk did not start, such as Claude Desktop's, are shown read-only: Nightdokk never writes to them or answers their permissions. Taking one over is not planned.
- Agents get rules and skills mounted read-only from a copy taken at one commit, not copied into their worktree and not passed as prompt flags (`agent-rules`).
- The MVP starts orchestrator runs from a start form on the Orchestrators tab, on Nightdokk's own repository and without boards. Until `delegate-task`, tasks are not linked to runs, and agents start from your laptop.
- Dictation is recognised by Whisper on your computer, not by the browser, which knows one language at a time and does not work in the Claude app's browser, and not by a cloud service. Before `speech-to-text` is built, a script measures its time, memory, and quality for Ukrainian, English, and both on your laptop, for the grey preview while you speak as well as for the final text. Until then the prototype's dictation uses the browser's recognition as a stand-in.
- The Orchestrators table shows stages as one bar inside the Stage column, not a column per stage, so the table fits without scrolling sideways. Rounds get their own column: `2/7` and a mark for the last round (✓ passed, ✗ failed, ↩ sent back).
- Statuses are written in capital letters, and a running status blinks its dot without changing its size.
- Every color, corner, shadow, line, padding, font and chart style comes from one file per theme, such as `frontend/src/styles/themes/shift-log.css`, with colors in OKLCH and a light and a dark side. A theme changes the look, never the layout or the content. Selection, focus and hover use the one accent; needs you, running, ready, done and failed each have one color, paired with a mark of its own shape. Text keeps 7:1 and marks 3:1 on every surface, checked in `frontend/src/styles/theme.test.ts`. Status badges are neutral text on a soft tint with a colored mark.
- Run limits (`limit-settings`) start at 7 rounds, $5 for providers that report a price and 2M tokens for the others. A run keeps the limits it started with. At a limit it stops with the reason `round_limit`, `cost_limit`, or `time_limit` and asks: continuing adds one round, doubles the budget, or adds time. The default time limit is still open (decision 9).
- Pull requests are on GitHub only. GitLab, Bitbucket, and other hosts are not planned; a repository without GitHub still gets its branches, without a pull request.
- Checks run in each project's own CI, not on your machine: the pull request is opened after Work, before Agent review, and Checks pass when CI is green and it has no conflict and no unresolved comment other than the threads of Agent review. A project's Git hooks are only an early warning, because an agent can skip them. A check the branch broke, a conflict, and an unresolved comment each send the run back to Work by itself and count as a loop, so you do not have to pass them on. Only a conflict in a run that is ready for your review waits for you (`pr-problems`). When the GitHub Actions minutes ran out, Nightdokk asks you whether to continue this run without CI.
- Mutation testing runs weekly and on demand on `core/` and the domain code, never on every pull request (`mutation-tests`). A profile may also add it as a review step with a limit of its own.
- Inbox pictures are stored with the item, without their metadata such as location, at most 10 per item and 20 MB each. Turned into a note, they are saved beside it in the vault and the note embeds them. Text in them is read on your computer, as dictation is, not by a cloud service.
- The vault owns notes, because Obsidian is the editor you already use: Nightdokk shows a note's properties as written and adds no status of its own. There is one vault, outside every repository, with three folders, `Dictionary`, `Discoveries`, and `Knowledge`, shown as a tree on the Knowledge page. Tags are the one thing Nightdokk changes, and only when you add or remove one; the knowledge manager may edit notes later, on request. A project's own docs are not kept in the vault: they are read from its repository.
- A manager is the same chat on every page. The page gives it its context, and a role, versioned in Agents & Skills like an agent's, says what it is for, what it does on its own, what only after you confirm, and what never.
- The backend reads and writes the vault's Markdown files itself (`vault-notes`, `note-editing`), so notes work while Obsidian is closed. The Obsidian CLI talks to the running app, so it is only an extra when Obsidian is open: search, tags, renames that update links, and unresolved links. Opening a note stays an `obsidian://` link, and the prototype does not change.
- Every action on a session is saved in the database first, and one executor per session carries it out. A cancel is remembered while Podman does not answer, and replies wait only for others of the same session. The reasons are in the [design](./designs/session-actions.md).

**Open**

- **2. Estimated prices** for token-only providers: show tokens only, or add an estimate from a versioned price table marked as an estimate? Recommended: tokens only until a comparison needs it.
- **3. Who captures screenshots:** the agent in each round, or a fixed script per project run after each round. Recommended: the script, so rounds compare cleanly. Also decide what runs without UI changes attach instead.
- **4. Context usage:** no provider integration reports it today. Show an approximate value, or leave it out? Recommended: leave it out until it can be measured.
- **6. Managers** (`manager-boards`): which model each role sets, and whose limits they use.
- **7. Agents and skills** (`library`): do their files in the provider's folders stay the source of truth, or does Nightdokk keep the versions? Recommended: the files stay the source, and Nightdokk stores a copy of each version a run used.
- **8. Limits per project** (`limit-settings`): may a project override the global limits? Recommended: yes, but only to tighten them, so a repository cannot raise what you set.
- **9. Default time limit** (`run-budget`): how long a run may work before it asks. Recommended: 2 hours of working time; waiting for you or for a provider limit does not count.
- **10. Where the dictionary comes from** (`vault-design`): the content of the 72 terms of the "AI Dictionary" vault originally comes from a source that is not recorded. Find it before the vault is ever published.
- **11. Coordinator commands** (`coordinator`): how an agent in a container sends its commands to the Control Plane and reaches nothing else. Recommended: a token for each session, valid only for its own run, and a list of commands kept in the Control Plane. The way out of the container is still to be tried, because its network reaches only the proxy.
- **12. Review steps at once** (`review-queue`): how many containers your machine carries. Measure with `resource-usage` first.
- **13. Checks without GitHub** (`pr-status`): a repository without GitHub has no pull request and no CI to wait for. Recommended: say so in the run and ask you whether to continue without Checks, as when the GitHub Actions minutes ran out.
- **14. Login broker** (`login-broker`): which providers let a broker outside the container hold the login. Omnigent does it for a Claude subscription, only when Claude runs through its SDK and without refreshing the token, and has no broker for a ChatGPT subscription or Antigravity. Recommended: try all three first, and build it for Claude alone if the others do not allow it.
- **17. A new run while Podman does not answer:** today it is refused, although runs can wait in a line. Recommended: put it in the line.
- **18. Errors of the provider:** a session waits 10, 30, then 90 seconds and fails at the fourth error in a row, so an outage of a few minutes can end it. For Podman it waits without a limit. Recommended: wait longer.
- **19. When silence is a failure:** 20 minutes without output count as a failure. Should such a session pause instead, and after how long? A failed session can go on with your next message (`saved-endings`), and `run-retry` covers a new try of a failed run or step.
- **20. Uncommitted changes in a run:** they are deleted with the clone, 7 days after the run is completed or cancelled if its commits were fetched, and nothing warns you. For a session you talk to directly, the question before you archive it will (`sessions-tab`). Recommended: at least a warning.
- **21. Daily backups:** off until you turn them on. Recommended: on from the start.
- **23. Runs at once:** 3, without a recorded reason. Measure with `resource-usage` first, as for decision 12.
