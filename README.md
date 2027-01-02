# Nightdokk

Nightdokk is a local web dashboard for running Claude Code, Codex, and Antigravity in isolated rootless containers. Its API runs live sessions, takes replies with files, runs tasks with checks and your approval, and compares tagged sessions by duration, token usage, and completion rate; the web UI is being built in the prototype first.

## Prerequisites

- [Git](https://git-scm.com/)
- Node.js 24.12+ and npm 10+, which run the server. The `npm` package of Ubuntu 26.04 is older, so install Node.js from [nodejs.org](https://nodejs.org/) there
- Python 3.12+ and [uv](https://docs.astral.sh/uv/). The `uv` package of Fedora does not download Python by itself, so run `uv python install 3.12` there before `npm run setup`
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

To override defaults, set `NIGHTDOKK_DB_PATH` (an absolute path, default: `data/server/nightdokk.db` in this folder) or `NIGHTDOKK_SESSION_IMAGE` (default: `localhost/nightdokk-session:dev`) before running `npm start`. To re-open the running dashboard in your browser at any time, run:

```sh
npm run open
```

If you used Nightdokk before its new server, `npm start` asks you to [change to it](./docs/development.md#changing-to-the-new-server) first.

### 4. Register a Git repository

Add an existing local Git repository using its absolute path (optionally pass `worktrees_root` to discover secondary worktree checkouts):

```sh
curl -fsS http://127.0.0.1:8000/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"name":"My project","repo_path":"/absolute/path/to/repo","default_branch":"main"}'
```

Save the returned `id` if you plan to launch sessions via the API.

## Using Nightdokk

The web page at **[http://localhost:5173](http://localhost:5173)** is empty for now: features move into it from the prototype one at a time, and its button opens the prototype, which shows the planned UI on mock data. Until then, sessions are started and answered through the API ([http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)).

- **Artifacts:** Files written by the agent under `/artifacts` are saved on the host in `artifacts/<session-id>/` next to the database.
- **Review changes:** Each session runs on an isolated Git clone under `sessions/<id>/workspace` next to the database, where `<id>` is the session, or the run for the sessions of a run. When it completes, fails, is cancelled, or is archived, its commits are fetched into your repository as branch `nightdokk/<id>`; your checked-out branch and working tree are not touched. If the agent made no commits, no branch is created. Uncommitted changes stay only in the clone, which is deleted 7 days after the session was archived; a clone whose commits could not be fetched is kept. A run archives its sessions when it is completed or cancelled. You archive a session of your own with `POST /api/sessions/{id}/archive`, and until then its files are kept.

## Runs

A run does one task in the Nightdokk repository, checks the result and waits for your approval. Start one with the task in your own words:

```sh
curl -fsS http://127.0.0.1:8000/api/runs \
  -H 'Content-Type: application/json' -d '{"task":"Describe the backup folder in the README."}'
```

Check it. Once it waits for your approval, its `state` is `waiting_input` and its `approval` holds the `session_id` of the finished work:

```sh
RUN_ID="your-run-uuid"
curl -fsS "http://127.0.0.1:8000/api/runs/$RUN_ID"
```

Look at the commits on the branch `nightdokk/<run-id>`, then approve them with the same `session_id`:

```sh
SESSION_ID="session-id-from-approval"
curl -fsS -X POST "http://127.0.0.1:8000/api/runs/$RUN_ID/approve" \
  -H 'Content-Type: application/json' -d "{\"session_id\":\"$SESSION_ID\"}"
```

An approval counts only for that session. If the run waits for something else, the answer is `409`.

## Storage & Backups

- By default, Nightdokk keeps session and usage records for analytics, prunes detailed events after 90 days, removes the clones of sessions 7 days after they were archived once their commits are fetched, and removes unpinned artifacts 30 days after the session was archived.
- Daily SQLite online backups (7 daily + 4 weekly), each checked before it counts, go to `backups/` next to the database (override with `NIGHTDOKK_BACKUP_DIR`; the new server in `server/` then uses the folder `server/` inside it, so it never touches the copies of the old one). They are on for a new installation; an older one keeps its setting. The Settings page switches them.
- Before an update changes the database schema, Nightdokk copies the database to the same folder. To go back to the old version, see [restoring the database](docs/development.md#restoring-the-database-after-an-update).

## Development & Architecture

- [Documentation map](docs/README.md) — where everything is described, including the [roadmap](docs/roadmap.md) and [known issues](docs/known-issues.md).
- [Development guide](docs/development.md) — demo mode without Podman (`npm run demo`), checks and tests (`npm run check`), and architecture diagrams (`npm run architecture`).
- [Projects guide](docs/projects.md) — how to add a project to `projects/`, its config, and its labels.
- [SPEC.md](SPEC.md) — how the system works.

## License

Nightdokk is licensed under the [MIT License](LICENSE).
