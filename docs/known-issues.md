# Known issues

Open engineering problems only. Remove an entry when it is fixed, and add one when you find a problem you are not fixing now. New features belong in the [roadmap](./roadmap.md).

Last checked against the code: 2026-12-22.

## Fix first

| # | Problem | Where | What to do |
|---|---|---|---|
| 1 | Files an agent writes to `/artifacts` are never listed by the API; only your uploads are. The demo server's fake adds the record itself. | `server/src/app/sessions.ts`, `server/src/test/demo/demo.ts` | Index agent files; the demo server then needs no fake record |
| 2 | An agent can read the provider login mounted into its container ([what of it](../SPEC.md#the-provider-login)): the CLI runs as the agent's user and rewrites the file when it refreshes its token, so neither a read-only mount nor file permissions hide it. Its network reaches only [allowed hosts](../SPEC.md#25-the-network), but each of them accepts requests made with an account or key an attacker names in a prompt, so the login could still leave that way: the provider's API (`api.anthropic.com`, `api.openai.com`, and `www.googleapis.com`, the widest), the git host, and the registries. The proxy checks only the `CONNECT` host, not the server name inside TLS, so it also relies on those services refusing requests for other domains. | `adapters/podman.py` | Sign each CLI in with an account used for nothing else. A fix needs a broker outside the container that holds the token and adds it to the provider's requests (`login-broker`) |
| 3 | The Claude and Codex state volumes stay writable, so an agent can leave settings, hooks, or MCP servers there (`~/.claude/settings.json`, `~/.codex/config.toml`) that every later session of that provider loads, and can read earlier sessions' conversations. Only agy's hook and plugin files are [locked](../SPEC.md#25-the-network). | `adapters/agent_files/` | Lock the config files of Claude and Codex the way agy's are, or mount only the login and a per-session folder (`provider-config-lock`) |

## Agent runs

| Problem | Where | Roadmap |
|---|---|---|
| Only Claude can ask a question. A usage limit in Antigravity fails the run. | `adapters/providers/` | `codex-signals`, `antigravity-signals` |
| When Antigravity loses its connection without noticing, it stays silent. Its session waits for the connection only after 20 minutes without output, because Antigravity gives no earlier sign. If the break lasted under 10 seconds, or up to about 25 on a very busy computer, Nightdokk may not see it, and the session then stops as `stalled`. | `app/limits.py`, `app/connections.py` | – |
| A paused session can continue without the full minute of stable connection, when such a short break falls between two checks, or when the computer sleeps right before the agent starts. If the agent then loses its connection, the session waits again. | `app/connections.py` | – |
| A session that starts right before the next check of a provider that had no session can be taken for one whose connection broke. If it is then silent for 20 minutes, it continues instead of stopping as `stalled`. | `app/connections.py`, `app/limits.py` | – |
| A cancel or an archive in the instant before an agent starts does not prevent the start. The agent is stopped right after it. | `app/session_executor.py` | – |
| Nothing can pause a session, although the `paused_user` state exists. | `app/sessions.py` | `run-pause` |
| The limits of 10,000 events and 64 MB of output count all rounds of a session together, and its duration in the analytics includes the time it waited for the checks. | `app/stream_files.py`, `features/analytics/sqlite.py` | `step-stats` |
| A limit that Antigravity hits is not recognised, so the footer learns about it only from the next question. The limits of the Claude and GPT models in Antigravity are not shown, because agents use its default model. | `adapters/providers/` | `antigravity-signals` |
| Claude's weekly limits of single models are not shown. An agent that hits one waits for its reset, and the queue with it, but the footer does not show why. | `adapters/providers/claude_limits.py`, `app/recovery.py` | – |
| Nothing deletes old Claude conversations any more, also those of archived sessions, so the state volume of Claude keeps growing. No check looks at this volume by itself: `npm run doctor` only reports less than 5 GB free on the whole disk where Podman keeps it, and the 5 GB check before a session starts is for your disk, not the Podman machine's. | `containers/claude/managed-settings.json` | – |
| On macOS a session can start with only 1 GB free right now, counting on macOS to free the rest. Apple does not say that a plain write gets that space in time, so an agent, or the disk of the Podman machine, may still run out of space during a burst of writing. | `adapters/disk_space.py` | – |
| The update command counts only the space that is free right now and asks for 2 GB, so on macOS it can refuse an update although Finder shows far more. | `scripts/updates/install.mjs` | – |
| Token totals are missing while a turn is running, and no price is stored. | `adapters/providers/` | `run-budget` |
| `pr_url` of a session is never set. The pull request belongs to the run. | `core/models.py` | – |
| A project without GitHub, and a run from before pull requests, still use the check set in a container. It goes when checks on GitHub have worked for real runs. | `features/local_checks/` | – |
| A session whose prompt a `UserPromptSubmit` hook refused shows as Done, although the agent did nothing. Claude reports it like the answer to a command such as `/context`. | `adapters/providers/claude.py` | – |
| The Claude parser has no recording of a successful run, only of ones that a hook stopped, that lost the connection or that were signed out; the successful sample is written from the documented message shapes. | `backend/tests/fixtures/providers/claude/` | – |
| The session image pins Claude Code 2.1.346, where `opus` and `sonnet` still mean 5.5: 5.6 needs [2.1.354 or later](https://code.claude.com/docs/en/model-config). A family means the newest version that the pinned CLI knows, so each release needs a new pin. | `containers/Containerfile` | – |
| Codex and Antigravity have no name for the newest version of a family and do not report the version that ran. Nightdokk passes them no model today. To pass a family, it would pick the highest version from `codex debug models` or `agy models` inside the container, and record what it passed. | `adapters/providers/` | – |
| Tool events store only the tool's name. | `app/sessions.py` | `run-activity` |
| agy's web tools stay off only while the places it reads hooks, plugins, and settings from match `LOCKED_FILES`, `LOCKED_FOLDERS`, and the clone check, which were measured on agy 1.5.30, and while it reads them only at start. A new agy version can add places: run `NIGHTDOKK_LIVE_PROVIDERS=1 pytest -m podman tests/test_agy_web_tools.py` when the pin changes. A repository that keeps agy hooks or plugins in `.agents` cannot run with agy. | `adapters/agent_files/antigravity.py` | – |
| Podman's live reading of a log drops lines once its container has ended ([podman#21914](https://github.com/podman-container-tools/podman/issues/21914)). So live lines count only if the container still ran afterwards, and the whole log is read once more at the end. That this order is enough was read in the source of Podman 6.2.1. With another version, a difference to the live lines is an error in the server's log, with the container and the first line that differs. When Podman repairs it, the live reading is enough. | `adapters/podman_live.py`, `adapters/podman_logs.py` | – |
| The error output of an agent is read after its other lines. It is not saved when the agent ends with a result of its own, or when Nightdokk stops it, for example after 20 minutes of silence, although it could explain why the agent hung. To save it, each way to remove a container would first have to read the rest of the log. | `adapters/podman_logs.py`, `app/log_readers.py` | – |
| While a log is read, 8 bytes for each line stay in memory until the last reading has ended, to compare the live lines with the whole log. That is 8 MB for a million lines. Only a log of about 50 million lines would hurt | `backend/src/nightdokk/adapters/podman_logs.py` | – |
| On a Mac, the new server saves about 65 lines of output a second, for all sessions together. For each line it waits about four times until the disk has really written it, 4 ms each. Today's backend saves 700 to 1,000, because Python's file writes and Apple's SQLite wait less, so a power cut could cost it the last lines. A real Claude session printed at most 46 lines in its busiest minute and 7 in its busiest second, so 10 such sessions need about 8 a second. An agent that prints more is saved late, not wrongly. The repair would be to save all lines that arrived together in one step. The output of checks is saved once, at their end. | `server/src/app/savedLog.ts`, `server/src/app/outputReader.ts` | – |
| The hosts a session was refused reach the API as a `network_blocked` event when the session stops running, but no page shows them, and none are reported while it runs. | `app/sessions.py`, `api/events.ts` | `run-activity` |
| The UI does not show whether a session's commits reached your repository. Uncommitted changes are deleted with the clone. | `app/branches.py` | `run-diff` |
| Tag analytics counts sessions, but a tag now belongs to a run: a tagged run with five steps adds five to `session_count`, and completion and the medians are per step. Nothing changes on today's data, because no workflow run has tags. | `features/analytics/sqlite.py` | `step-stats` |
| Every run, in any project, is checked with the Nightdokk check set, and that set checks only the frontend, and all of `server/` except its tests: the session image has no `uv`, so the backend and repository checks and the tests of `server/` cannot run in it. | `features/local_checks/models.py`, `containers/Containerfile` | `orchestrator-profiles` |
| Only runs in the Nightdokk home project are checked; a run in another project is never checked or sent back to Work, until projects have check sets (`orchestrator-profiles`). A verdict caused by the machine rather than the code, such as a registry outage, an out-of-memory kill, a full disk, or a commit without `frontend/` or `server/`, is red and permanent for its commit: the run goes back to Work and a work agent is asked to fix what it cannot, until the round cap fails the run. No page or endpoint shows the check log yet. | `features/local_checks/`, `app/orchestrator_runner.py` | `run-details` |
| The checked commit defines its own check scripts: the `npm ci` lifecycle scripts, `check:frontend` and `check:server` come from the agent's commit, so an agent can change them until they pass. The change is visible to the agent review and to your review of the run. | `features/local_checks/models.py` | `orchestrator-profiles`: your check profile sets the commands |
| Check logs under `artifacts/checks/` are never removed. | `features/local_checks/service.py` | – |
| A check set that keeps ending without a verdict, such as code in the commit that kills the check shell, runs again every 10 minutes with no limit, and its run stays `running` until you cancel it, and the hourly container cleanup can remove a check container before its exit code is read, which also costs a rerun. | `features/local_checks/service.py`, `app/containers.py` | – |
| A run that returns from `waiting_input` (approval or an answer) or `paused_limit` continues at once, so the number of working runs can be above `MAX_WORKING_RUNS` until others finish; the limit holds back only new starts. The limit counts runs, not what a run's container uses. | `app/orchestrator_runner.py`, `core/run_capacity.py` | `limit-settings`, `resource-usage` |
| A signed-out Codex or Antigravity fails all its queued runs one after the other, because they report a general error. Each needs a recorded example of its sign-out. | `adapters/providers/codex.py`, `adapters/providers/antigravity.py` | – |
| When several checkouts of Nightdokk share the sign-ins, `npm run auth:<provider>` tells only the one it runs in. Work that waits in another needs **Try again** in the provider limits of its page. | `scripts/sign-in-mark.mjs` | – |
| A usage limit that was lifted early holds the queue until its first reset time. | `core/queue_holds.py` | – |
| A start that is sent twice, for example because the connection broke before the answer, can still create two runs in two cases: `POST /api/orchestrators`, which takes no key, and a `POST /api/runs` without its optional `key`. The product always sends the key, so there a second press on Start finds the first run. | `api/orchestrators.py`, `app/run_starts.py` | – |

## Backend

| Problem | Where | Roadmap |
|---|---|---|
| Logging is minimal. Orphaned containers are stopped without a log entry, and an event over 8 KB is replaced by a marker. | `app/reconciler.py`, `adapters/sqlite/sessions.py` | `observability` |
| Every second, the check for stalled sessions and the start of missing log readers look up the running sessions with a query that reads the whole session history, so both get slower as it grows. `list_running_sessions` uses the index. | `app/limits.py`, `app/log_readers.py` | – |
| If a backup succeeds while the database is locked, the old failure stays saved. `npm run doctor`, and after a restart also the Settings page, shows it until the next backup. The copy itself is good. | `set_backup_failure` in `adapters/sqlite/retention.py` | – |
| The network proxy listens on every interface, so other containers on Podman's `podman` network can use it with that session's allowlist. Binding to the session network alone needs its address before the proxy starts. | `adapters/egress_proxy.py` | – |
| If all start scripts are killed with `kill -9`, the backend they started goes on without them. The next start of the same server takes another port and ends with "Another Nightdokk is already using" and the path of the database, until you end that process. Two backends never share a database, because each holds its lock itself. | `scripts/supervisor.mjs`, `server/src/database/database.ts` | – |
| A refused-hosts summary is lost if the proxy is killed instead of stopped, for example by memory; the session then changes state without a `network_blocked` event. | `adapters/podman.py` | – |
| Debian packages in the session image are not pinned, so two builds can hold different versions of Git, Python, or Mesa. | `containers/Containerfile` | – |
| Git on an agent's clone ignores your global config, so files that need a filter of yours, such as Git LFS, would show as changed. | `adapters/git.py` | `run-diff` |
| A run fails, although its work is there, when the agent amends or rebases a commit that was already fetched, or commits on a branch of its own. The prompts tell it not to. The clone is kept. | `fetch_branch` in `adapters/vcs.py` | – |
| Any Git failure while looking for a fetched commit counts as "the commit is missing", because Git reports an unknown object as an error. | `_has_commit` in `adapters/vcs.py` | – |

## Frontend

| Problem | Where | Roadmap |
|---|---|---|
| `Session.paused_limit` and `LimitWindow.remaining_pct` lost their narrow unions in the generated types, because the backend models them as flat fields. | `core/models.py`, `api/schema.ts` | `correlated-types` |
| HTTP responses are cast to the generated types without a check at run time; only live events are checked. | `api/client.ts` | – |
| Three feature folders are larger than the 400 lines a new one may have: `agents/`, `experiments/`, and `library/`. | `scripts/features.mjs` | – |
| A syntax highlighting failure silently leaves plain text. | `ui/CodeBlock.tsx` | – |
| A backward-compatibility shim upgrades profile libraries saved by an older prototype, renaming its starting profiles: `Default`, `default` and `standard` to `Standard`, `low-cost` to `Low cost`, and `double-review` to `Double review`. A profile keeps its old name when another one already has the new name. It also turns a saved model version, such as `claude-opus-5-5`, into its family. Delete it once no browser holds that data. | `prototype/profileMigration.ts` | – |
| A step's `effort` is optional only so that settings without one, such as blind-test variants, can share the editor. | `features/stage-steps/StageStepList.tsx` | – |
| The change diagram falls back to system colours when a theme token has no value, so a missing token goes unnoticed. | `features/change-insights/ChangeDiagramCard.tsx` | – |
| The chat input measures its text in JavaScript to grow. CSS `field-sizing: content` replaces it once Safari and Firefox support it. | `ui/AutoGrowTextArea.tsx` | – |
| `domain/` imports nothing, so it repeats values of `ui/`, `styles/` and the API; a typecheck test keeps the copies in step. | `domain/boundaries.test.ts` | – |
| If switching on backups fails, the page cannot read the setting right after that, and you then switch backups on in another tab, the first tab keeps the old error until you use its switch or open Settings again. | `features/settings/GeneralSettings.tsx` | – |
| The Runs page asks for the newest 500 workflow runs only (`GET /api/runs?kind=workflow&limit=500`), so an older run that waits for you is missing once more than 500 newer ones exist. | `frontend/src/api/client.ts` | – |

## Tests and checks

| Problem | Where | Roadmap |
|---|---|---|
| Older tests still assert styles, test ids or positions, and are exempt from those rules. | `TESTS_TO_FIX` in `frontend/eslint.config.js` | – |
| A jsdom test fakes element sizes, which belongs in Playwright. | `ui/AutoGrowTextArea.test.tsx` | – |
| The Claude Code hook that cleans pull request descriptions ignores every error it meets. | `scripts/hooks/pr-description-hook.mjs` | – |
| `scripts/run.mjs` is not linted. | `scripts/` | – |
| Git helpers are repeated across the backend tests. | `backend/tests/` | – |
| There is no fixed set of tasks for checking whether a change to prompts, rules, or models helps. | – | `agent-evals` |
| A second usage-limit hold in one round does not fail the run yet, because only the fixed cap on work rounds exists, not the round limit of Settings (`turn-recovery` is only built for sessions). The result fields `api_error_status` and `stop_reason: refusal` are taken from the CLI's documented shape and not yet seen in a real refusal or 503; fixtures are recorded when a real one is seen. | `app/recovery.py` | `round-limit` |
