# Known issues

Open engineering problems only. Remove an entry when it is fixed, and add one when you find a problem you are not fixing now. New features belong in the [roadmap](./roadmap.md).

Last checked against the code: 2026-12-22.

## Fix first

| # | Problem | Where | What to do |
|---|---|---|---|
| 1 | Files an agent writes to `/artifacts` are never listed by the API; only your uploads are. The demo server's fake adds the record itself. | `app/sessions.py`, `demo/server.py` | Index agent files; the demo server then needs no fake record |
| 2 | An agent can read the provider login mounted into its container ([what of it](../SPEC.md#the-provider-login)): the CLI runs as the agent's user and rewrites the file when it refreshes its token, so neither a read-only mount nor file permissions hide it. Its network reaches only [allowed hosts](../SPEC.md#25-the-network), but each of them accepts requests made with an account or key an attacker names in a prompt, so the login could still leave that way: the provider's API (`api.anthropic.com`, `api.openai.com`, and `www.googleapis.com`, the widest), the git host, and the registries. The proxy checks only the `CONNECT` host, not the server name inside TLS, so it also relies on those services refusing requests for other domains. | `adapters/podman.py` | Sign each CLI in with an account used for nothing else. A fix needs a broker outside the container that holds the token and adds it to the provider's requests |
| 3 | The Claude and Codex state volumes stay writable, so an agent can leave settings, hooks, or MCP servers there (`~/.claude/settings.json`, `~/.codex/config.toml`) that every later session of that provider loads, and can read earlier sessions' conversations. Only agy's hook and plugin files are [locked](../SPEC.md#25-the-network). | `adapters/podman.py`, `adapters/providers/` | Lock the config files of Claude and Codex the way agy's are, or mount only the login and a per-session folder |

## Agent runs

| Problem | Where | Roadmap |
|---|---|---|
| Only Claude can ask a question or report a usage limit. A limit in Codex or Antigravity fails the run. | `adapters/providers/` | `codex-signals`, `antigravity-signals` |
| Nothing can pause a session, although the `paused_user` state exists. | `app/sessions.py` | `run-pause` |
| Each workflow step, retries included, starts an agent without memory of earlier attempts. | `app/orchestrator_runner.py` | `stage-loops` |
| The 5h/7d limits appear only after a limit is hit, because no provider reports its quota. | `fetch_quota` in `adapters/providers/` | `provider-quota` |
| Token totals are missing while a turn is running, and no price is stored. | `adapters/providers/` | `run-budget` |
| `pr_url` is never set. | `core/models.py` | `pr-create` |
| The Claude parser has no recording of a successful run, only of a signed-out one; the successful sample is written from the documented message shapes. | `backend/tests/fixtures/providers/claude/` | – |
| Tool events store only the tool's name. | `app/sessions.py` | `run-activity` |
| agy's web tools stay off only while the places it reads hooks, plugins, and settings from match `LOCKED_FILES`, `LOCKED_FOLDERS`, and the clone check, which were measured on agy 1.5.30, and while it reads them only at start. A new agy version can add places: run `NIGHTDOKK_LIVE_PROVIDERS=1 pytest -m podman tests/test_agy_web_tools.py` when the pin changes. A repository that keeps agy hooks or plugins in `.agents` cannot run with agy. | `adapters/providers/antigravity.py` | – |
| The hosts a session was refused reach the API as a `network_blocked` event when the session stops running, but no page shows them, and none are reported while it runs. | `app/sessions.py`, `api/events.ts` | `run-activity` |
| The UI does not show whether a session's commits reached your repository. Uncommitted changes are deleted with the clone. | `app/branches.py` | `run-diff` |
| Tag analytics counts sessions, but a tag now belongs to a run: a tagged run with five steps adds five to `session_count`, and completion and the medians are per step. Nothing changes on today's data, because no workflow run has tags. | `features/analytics/sqlite.py` | `step-stats` |
| Every run, in any project, is checked with the Nightdokk check set, and that set checks only the frontend: the session image has no `uv`, so the backend and repository checks cannot run in it. | `features/local_checks/models.py`, `containers/Containerfile` | `orchestrator-profiles` |
| Only runs in the Nightdokk home project are checked; a run in another project is never checked or sent back to Work, until projects have check sets (`orchestrator-profiles`). A verdict caused by the machine rather than the code, such as a registry outage, an out-of-memory kill, a full disk, or a project without `frontend/`, is red and permanent for its commit: the run goes back to Work and a helper is asked to fix what it cannot, until the round cap fails the run. No page or endpoint shows the check log yet. | `features/local_checks/`, `app/orchestrator_runner.py` | `run-details` |
| The checked commit defines its own check scripts: the `npm ci` lifecycle scripts and `check:frontend` come from the agent's commit, so an agent can change them until they pass. The change is visible to the agent review and to your review of the run. | `features/local_checks/models.py` | `orchestrator-profiles`: your check profile sets the commands |
| Check logs under `artifacts/checks/` are never removed. | `features/local_checks/service.py` | – |
| A check set that keeps ending without a verdict, such as code in the commit that kills the check shell, runs again every 10 minutes with no limit, and its run stays `running` with no session and nothing to cancel, and the hourly container cleanup can remove a check container before its exit code is read, which also costs a rerun. | `features/local_checks/service.py`, `app/containers.py` | – |
| A run that returns from `waiting_input` (approval or an answer) or `paused_limit` continues at once, so the number of working runs can be above `MAX_WORKING_RUNS` until others finish; the limit holds back only new starts. The limit counts runs, not what a run's container uses. | `app/orchestrator_runner.py`, `core/run_capacity.py` | `limit-settings`, `resource-usage` |
| A `queued` run cannot be cancelled: the only cancel goes through a session, and a queued run has none, so it starts when a place is free. | `core/run_stages.py` | `run-cancel` |
| The run page cannot approve a human gate of a workflow run; only `POST /api/orchestrators/{id}/approve` does. The page has to send the `approval.session_id` of the run it showed. | `features/run-details/` | `run-decisions` |

## Backend

| Problem | Where | Roadmap |
|---|---|---|
| Logging is minimal. Orphaned containers are stopped without a log entry, and an event over 8 KB is replaced by a marker. | `app/reconciler.py`, `adapters/sqlite/sessions.py` | `observability` |
| If a first start fails and the database also refuses to save that failure, the session stays in `provisioning` until you cancel it or Nightdokk restarts. | `_fail_start` in `app/sessions.py` | – |
| A workflow run whose stored profile can no longer be read after its first step stays `running`, keeps its place, and logs an error every second. The other runs go on, but as many such runs as there are places block the queue. | `tick` in `app/orchestrator_runner.py` | – |
| If Nightdokk stops while it compresses the log of an ended session, that log stays uncompressed, because only the change to an ended state starts the compression. | `_archive` in `app/sessions.py` | – |
| An agent that creates a folder named `stream.jsonl.gz` or `stream.jsonl.gz.tmp` in `/artifacts` makes the compression of its log fail. The log stays uncompressed, and if this happens while Nightdokk starts, that start fails and the next one works. | `archive_stream` in `app/stream_files.py` | `agent-artifacts` |
| A node's heartbeat is never updated. | `core/models.py` | `limits-header` |
| A session's network proxy and network are removed with its container. If Nightdokk stops between creating them and starting the container, or the container is removed outside Nightdokk, they stay until you remove them (`podman ps --filter label=nightdokk.egress`). | `adapters/podman.py`, `app/reconciler.py` | – |
| The network proxy listens on every interface, so other containers on Podman's `podman` network can use it with that session's allowlist. Binding to the session network alone needs its address before the proxy starts. | `adapters/egress_proxy.py` | – |
| A refused-hosts summary is lost if the proxy is killed instead of stopped, for example by memory; the session then changes state without a `network_blocked` event. | `adapters/podman.py` | – |
| Debian packages in the session image are not pinned, so two builds can hold different versions of Git, Python, or Mesa. | `containers/Containerfile` | – |
| Git on an agent's clone ignores your global config, so files that need a filter of yours, such as Git LFS, would show as changed. | `adapters/git.py` | `run-diff` |
| Any Git failure while looking for a fetched commit counts as "the commit is missing", because Git reports an unknown object as an error. | `_has_commit` in `adapters/vcs.py` | – |

## Frontend

| Problem | Where | Roadmap |
|---|---|---|
| `Session.paused_limit` and `LimitWindow.remaining_pct` lost their narrow unions in the generated types, because the backend models them as flat fields. | `core/models.py`, `api/schema.ts` | `correlated-types` |
| HTTP responses are cast to the generated types without a check at run time; only live events are checked. | `api/client.ts` | – |
| Four feature folders are larger than the 400 lines a new one may have: `agents/`, `experiments/`, `library/`, and `run-report/`. | `scripts/features.mjs` | – |
| A syntax highlighting failure silently leaves plain text. | `ui/CodeBlock.tsx` | – |
| A backward-compatibility shim upgrades profile libraries saved by an older prototype, renaming its `Default` profile to `default`. Delete it once no browser holds that data. | `prototype/profileMigration.ts` | – |
| A step's `effort` is optional only so that settings without one, such as blind-test variants, can share the editor. | `features/stage-steps/StageStepList.tsx` | – |
| The change diagram falls back to system colours when a theme token has no value, so a missing token goes unnoticed. | `features/change-insights/ChangeDiagramCard.tsx` | – |
| The chat input measures its text in JavaScript to grow. CSS `field-sizing: content` replaces it once Safari and Firefox support it. | `ui/AutoGrowTextArea.tsx` | – |
| `domain/` imports nothing, so it repeats values of `ui/`, `styles/` and the API; a typecheck test keeps the copies in step. | `domain/boundaries.test.ts` | – |
| The Agents page asks for the newest 500 workflow runs only (`GET /api/runs?kind=workflow&limit=500`), so an older run that waits for you is missing once more than 500 newer ones exist. | `frontend/src/api/client.ts` | – |
| A failed run counts as "needs you" for good, because the list cannot tell that you have seen the failure. The runs API will return the session's stop acknowledgement (`stop-reasons`). | `frontend/src/domain/orchestratorRuns.ts` | `stop-reasons` |

## Tests and checks

| Problem | Where | Roadmap |
|---|---|---|
| The state machine test compares the code with its own table, so a wrong transition would pass. Drive the whole session lifecycle with `hypothesis` against a table written by hand. | `tests/test_state_machine.py` | `property-tests` |
| Older tests still assert styles, test ids or positions, and are exempt from those rules. | `TESTS_TO_FIX` in `frontend/eslint.config.js` | – |
| A jsdom test fakes element sizes, which belongs in Playwright. | `ui/AutoGrowTextArea.test.tsx` | – |
| The Claude Code hook that cleans pull request descriptions ignores every error it meets. | `scripts/hooks/pr-description-hook.mjs` | – |
| `scripts/run.mjs` is not linted. | `scripts/` | – |
| Git helpers are repeated across the backend tests. | `backend/tests/` | – |
| There is no fixed set of tasks for checking whether a change to prompts, rules, or models helps. | – | `agent-evals` |
| A second usage-limit hold in one round does not fail the run yet, because only the fixed cap on work rounds exists, not the round limit of the profile (`turn-recovery` is only built for sessions). The result fields `api_error_status` and `stop_reason: refusal` are taken from the CLI's documented shape and not yet seen in a real refusal or 503; fixtures are recorded when a real one is seen. | `app/recovery.py` | `round-limit` |
