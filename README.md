# Nightdokk

Nightdokk is a local web dashboard for running Claude Code, Codex, and Antigravity in isolated rootless containers. Its API runs live sessions, takes replies with files, runs YAML pipelines, and compares tagged sessions by duration, token usage, and completion rate; the web UI is being built in the prototype first.

## Prerequisites

- [Git](https://git-scm.com/)
- Python 3.12+ and [uv](https://docs.astral.sh/uv/)
- Node.js 22.13+ and npm
- Rootless [Podman](https://podman.io/)

## Quick Start

### 1. Install dependencies & initialize Podman

From the repository root:

```sh
npm run setup
```

On macOS, this also initializes a Podman machine if one does not exist yet.

### 2. Build the session image & sign in to providers

Build the local session image (`localhost/nightdokk-session:dev`) with `claude`, `codex`, and `agy` preinstalled:

```sh
npm run image:build
```

Sign in once to the provider(s) you plan to use. Credentials and `--resume` state are stored in isolated Podman named volumes (never baked into the image):

```sh
npm run auth:claude
npm run auth:codex
npm run auth:antigravity
npm run auth:status
```

### 3. Start Nightdokk

```sh
npm start
```

This starts the Podman machine (on macOS if not already running), launches the backend API (`http://127.0.0.1:8000`) and builds the web dashboard, and automatically opens **[http://localhost:5173](http://localhost:5173)** in your browser.

To use Nightdokk from a tablet or phone on your home network, turn on **Settings → Remote access** and press **Connect device** to get a one-time link. Access stays on, also after a restart, until you turn it off.

If something does not work, run `npm run doctor`. It checks Podman, the session image, the database, backups, provider sign-ins and ports, and prints the fix for each problem.

To override defaults, set `NIGHTDOKK_DB_PATH` (an absolute path, default: `data/nightdokk.db` in this folder) or `NIGHTDOKK_SESSION_IMAGE` (default: `localhost/nightdokk-session:dev`) before running `npm start`. To re-open the running dashboard in your browser at any time, run:

```sh
npm run open
```

### 4. Register a Git repository

Add an existing local Git repository using its absolute path (optionally pass `worktrees_root` to discover secondary worktree checkouts):

```sh
curl -fsS http://127.0.0.1:8000/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"name":"My project","repo_path":"/absolute/path/to/repo","default_branch":"main"}'
```

Save the returned `id` if you plan to launch sessions or YAML pipelines via the API.

## Using Nightdokk

The web page at **[http://localhost:5173](http://localhost:5173)** is empty for now: features move into it from the prototype one at a time, and its button opens the prototype, which shows the planned UI on mock data. Until then, sessions are started and answered through the API ([http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)).

- **Artifacts:** Files written by the agent under `/artifacts` are saved on the host in `artifacts/<session-id>/` next to the database.
- **Review changes:** Each session runs on an isolated Git clone under `sessions/<id>/workspace` next to the database, where `<id>` is the session, or the run for the steps of a workflow. When it completes, fails, is cancelled, or is archived, its commits are fetched into your repository as branch `nightdokk/<id>`; your checked-out branch and working tree are not touched. If the agent made no commits, no branch is created. Uncommitted changes stay only in the clone, which is deleted 7 days after the session was archived; a clone whose commits could not be fetched is kept. A run archives its sessions when it is completed or cancelled. You archive a session of your own with `POST /api/sessions/{id}/archive`, and until then its files are kept.

## YAML Pipelines

Save a pipeline definition (for example `pipeline.yaml`):

```yaml
version: 1
name: plan-and-implement
defaults:
  provider: codex
  mode: autonomous
steps:
  - id: plan
    agent: planner
    prompt: "Write a plan for improving the repository README to /artifacts/PLAN.md."
    human_gate: true
    on_success: implement
  - id: implement
    agent: coder
    prompt: "Read /artifacts/PLAN.md, implement the approved plan, and commit your changes."
    on_success: done
```

Start the run (replace `PROJECT_ID` with your project's UUID from `GET /api/projects`):

```sh
PROJECT_ID="your-project-uuid"
python3 -c 'import json, pathlib, sys; print(json.dumps({"project_id": sys.argv[1], "yaml": pathlib.Path(sys.argv[2]).read_text()}))' \
  "$PROJECT_ID" pipeline.yaml | curl -fsS http://127.0.0.1:8000/api/orchestrators \
  -H 'Content-Type: application/json' --data-binary @-
```

Check the run. Once `plan` waits for your approval, its `state` is `waiting_input` and its `approval` holds the `session_id` of the finished step:

```sh
RUN_ID="your-run-uuid"
curl -fsS "http://127.0.0.1:8000/api/runs/$RUN_ID"
```

Look at what that step made, then approve it with the same `session_id`:

```sh
SESSION_ID="session-id-from-approval"
curl -fsS -X POST "http://127.0.0.1:8000/api/runs/$RUN_ID/approve" \
  -H 'Content-Type: application/json' -d "{\"session_id\":\"$SESSION_ID\"}"
```

An approval counts only for that step. If the run waits for something else, the answer is `409`.

Set `NIGHTDOKK_FF_YAML_ORCHESTRATOR=0` on the backend to refuse YAML pipelines. Runs started from a task, approvals and cancels go on working.

## Storage & Backups

- By default, Nightdokk keeps session and usage records for analytics, prunes detailed events after 90 days, removes the clones of sessions 7 days after they were archived once their commits are fetched, and removes unpinned artifacts 30 days after the session was archived.
- Daily SQLite online backups (7 daily + 4 weekly), each checked before it counts, go to `backups/` next to the database (override with `NIGHTDOKK_BACKUP_DIR`). They are on for a new installation; an older one keeps its setting. The Settings page switches them.
- Before an update changes the database schema, Nightdokk copies the database to the same folder. To go back to the old version, see [restoring the database](docs/development.md#restoring-the-database-after-an-update).

## Development & Architecture

- [Documentation map](docs/README.md) — where everything is described, including the [roadmap](docs/roadmap.md) and [known issues](docs/known-issues.md).
- [Development guide](docs/development.md) — demo mode without Podman (`npm run demo`), checks and tests (`npm run check`), and architecture diagrams (`npm run architecture`).
- [Projects guide](docs/projects.md) — how to add a project to `projects/`, its config, and its labels.
- [SPEC.md](SPEC.md) — how the system works.

## License

Nightdokk is licensed under the [Apache License 2.0](LICENSE).
