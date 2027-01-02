# Development & Testing Guide

Internal commands for running the mock UI server, individual services, linters, typecheckers, unit/integration tests, and Playwright layout tests. See [SPEC.md](../SPEC.md) for architecture.

## Available npm scripts (from repo root)

| Command                                           | Purpose                                                                                                                                                                                                                   |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`                                   | Install backend (`uv sync --frozen`), frontend (`npm install`), the TypeScript server (`npm --prefix server ci`), the architecture tools (`npm --prefix docs/architecture ci`), and initialize Podman VM on macOS         |
| `npm run image:build`                             | Build `localhost/nightdokk-session:dev` with `claude`, `codex`, and `agy`                                                                                                                                                 |
| `npm run doctor`                                  | [Check the local setup](#doctor) and say how to fix what is wrong                                                                                                                                                         |
| `npm run auth:claude`                             | Sign in to Claude Code inside the isolated `nightdokk-claude-state` volume                                                                                                                                                |
| `npm run auth:codex`                              | Sign in to Codex (`--device-auth`) inside `nightdokk-codex-state`                                                                                                                                                         |
| `npm run auth:antigravity`                        | Sign in to Antigravity (`agy login --no-browser`) inside `nightdokk-antigravity-state`                                                                                                                                    |
| `npm run auth:status`                             | Check saved login status for Claude, Codex, and Antigravity inside the container                                                                                                                                          |
| `npm start`                                       | Start the real backend, [build the site](#the-built-site-and-the-dev-server) and open it at `http://localhost:5173`                                                                                                       |
| `npm run update`                                  | [Update Nightdokk](#updating-nightdokk) to the newest `main`                                                                                                                                                              |
| `npm run demo`                                    | Start mock backend (no Podman/credentials) + frontend and open `http://localhost:5173`                                                                                                                                    |
| `npm run backend`                                 | Start only the real backend API on `http://127.0.0.1:8000`                                                                                                                                                                |
| `npm run frontend`                                | Start only Vite, with hot reload, on `http://localhost:5173` and open the browser                                                                                                                                         |
| `npm run prototype`                               | Open the mocked UI prototype, the reference for how the product will look                                                                                                                                                 |
| `npm run prototype:share`                         | Build the prototype and [open it to a tablet or phone](#the-prototype-on-another-device) with a one-time link                                                                                                             |
| `npm run prototype:link`                          | Print another one-time link while `prototype:share` runs in this worktree                                                                                                                                                 |
| `npm run gallery`                                 | Open the component gallery with every shared component and state                                                                                                                                                          |
| `npm run open`                                    | Open `http://localhost:5173` in the default browser. Use the address that `npm start` or Vite printed if it chose another port                                                                                            |
| `npm run check`                                   | Run all repository, backend, frontend, comment, format, architecture, duplicate code, property test, test hygiene, moved list, hook formatting, and security checks                                                       |
| `npm run check:repo`                              | Run the script tests, the session image check, the file check, feature folder check, roadmap check, status colors check, and project config check                                                                         |
| `npm run check:scripts`                           | Run the tests of the scripts in `scripts/`                                                                                                                                                                                |
| `npm run check:containerfile`                     | Check that the [session image](#session-image) has nothing floating, and that a download with a wrong checksum fails                                                                                                      |
| `npm run check:files`                             | Check every tracked file for whitespace errors, conflict markers, a newline at the end, and YAML and TOML syntax, and for comments in CSS, as the commit hook does for the staged ones                                    |
| `npm run check:projects`                          | Check the project configs in `projects-configs/`; see the [projects guide](./projects.md)                                                                                                                                 |
| `npm run check:backend`                           | Run Ruff, Pyright, import-linter, the Python comment check, complexipy (cognitive complexity), vulture (unused Python code), and Pytest. Pytest runs in parallel here, while `uv run pytest` runs serially, for debugging |
| `npm run check:comments`                          | Fail on a comment in `scripts/*.mjs`; see [comments](#comments)                                                                                                                                                           |
| `npm run format` / `npm run format:check`         | Format `frontend/`, `server/`, `scripts/` and the root JS and JSON files with Prettier, or only check them. The settings are in `.prettierrc`; Markdown and `docs/` are not formatted                                     |
| `npm run check:hook`                              | Test the formatting of staged files and the forbidden phrase jobs with the real Lefthook and Prettier                                                                                                                     |
| `npm run check:format`                            | Check the format of `scripts/` and the root JS and JSON files; `check:frontend` checks `frontend/`, `check:server` checks `server/` and `check:backend` checks Python                                                     |
| `npm run check:frontend`                          | Run the Prettier check, the TypeScript typecheck, ESLint, knip (dead code, and code that only the gallery uses), dpdm (circular imports), Vitest, and Vite build                                                          |
| `npm run check:server` / `npm run test:server`    | Check [the TypeScript server](#the-typescript-server): format, types, ESLint, knip and dpdm / run its tests                                                                                                               |
| `npm run trial:executor` / `npm run trial:server` | Load the executor alone / the whole TypeScript server with pretend agents in real Podman; see [trials](#trials-with-real-podman)                                                                                          |
| `npm run check:features`                          | Check that every feature has its own small folder and that folders do not depend on each other in circles                                                                                                                 |
| `npm run test:layout`                             | Run fast frontend-only Playwright layout & navigation regression tests against a build of the prototype; CI runs it [in four parts](#ci)                                                                                  |
| `npm run architecture`                            | Start a live viewer for the architecture diagrams                                                                                                                                                                         |
| `npm run check:architecture`                      | Check every import against the layer rules of the architecture model, and that its tables are up to date                                                                                                                  |
| `npm run check:duplicates`                        | Fail on code written twice in `frontend/src`, `server/src` or `backend/src`, tests left out, unless the pair of files is in `scripts/duplicates/allowed.txt` with a reason; see [duplicate code](#duplicate-code)         |
| `npm run check:property-tests`                    | Fail on pure logic of the product without a property test; see [property tests](#property-tests)                                                                                                                          |
| `npm run test:properties`                         | Run only the [property tests](#property-tests); `test:properties:quick` and `test:properties:deep` run fewer or many more examples                                                                                        |
| `npm run test:models`                             | Run the [design models](#design-models), which `npm run check` leaves out                                                                                                                                                 |
| `npm run check:test-hygiene`                      | Fail on a test that sleeps, polls, retries, is focused, or is skipped without a reason; see [test hygiene](#test-hygiene)                                                                                                 |
| `npm run moved`                                   | Show what the Python server has and the TypeScript server does not have yet; see [the move to TypeScript](#the-move-to-typescript)                                                                                        |
| `npm run check:moved`                             | Fail when `server/moved/` says that something moved and it has no partner                                                                                                                                                 |
| `npm run check:security`                          | Prove that each security check rejects a planted finding, audit every lock file for critical vulnerabilities, and scan the changes and every commit for secrets; see [security checks](#security-checks)                  |
| `npm run architecture:images`                     | Draw the layer tables, views and the generated part of `docs/architecture/README.md` again                                                                                                                                |
| `npm run roadmap`                                 | Rewrite the waves and diagrams in the [roadmap](./roadmap.md) from its feature tables                                                                                                                                     |
| `npm run check:roadmap`                           | Check the roadmap's dependencies and that its waves and diagrams are up to date                                                                                                                                           |
| `npm run api-types`                               | Write `frontend/src/api/schema.ts` from the backend; see [API types](#api-types)                                                                                                                                          |
| `npm run check:api-types`                         | Fail when `schema.ts` does not match the backend                                                                                                                                                                          |
| `npm run check:server-api`                        | Compare the [endpoints](#endpoints) of the TypeScript server with the Python ones                                                                                                                                         |
| `npm run executor-messages`                       | Write the schema and the TypeScript types of the [messages to the executor](#messages-to-the-executor)                                                                                                                    |
| `npm run check:executor-messages`                 | Fail when those two files do not match the Python models, or when a port has no fitting message                                                                                                                           |
| `npm run recordings`                              | Write the [recorded results](#the-move-to-typescript) of the Python parsers                                                                                                                                               |
| `npm run stories`                                 | Write the results of the [stories for both servers](#stories-for-both-servers) from the Python server                                                                                                                     |
| `npm run check:recordings`                        | Fail when the recorded results no longer match the Python parsers                                                                                                                                                         |
| `npm run schema`                                  | Write `backend/src/nightdokk/adapters/sqlite/schema.sql` from the migrations; see [database schema](#database-schema)                                                                                                     |

## The TypeScript server

`server/` will take over from the Python backend. Until then nothing starts it: `npm start` and an installed version do not use it. It needs Node.js 24.12 or newer, which runs its `.ts` files directly, so there is no build.

- **Code** is in `server/src/`, one folder for each part: `core`, `app`, `database`, `executor`, `providers`, `api`, `features` and `start`. The [architecture model](./architecture/README.md) says which may import which. A folder appears with its first file.
- **Imports** are relative and name the file, such as `../core/clock.ts`. There is no `@/`. `import()` takes its path in plain quotes, because the checks read only those. Every code file ends in `.ts`, and what Node cannot run directly, such as enums and decorators, fails.
- **Tests** are next to the code, in `*.test.ts`. On your computer Vitest uses at most 2 workers, in CI all it can.
- **Unused code:** knip starts from the tests and from the shared types, because nothing else uses the server yet. Other code that no test reaches fails.
- **A new package:** pick a version at least 7 days old and run `npm --prefix server install <package>@<version>`.
- **Labels:** the first feature adds `server/src/features/{feature}/**` to `features` in `projects-configs/nightdokk.yml`, and `npm run check:projects` fails until then. The first file in `server/src/database/` adds `server/src/database/**` to the area `data`, which no check asks for. A pattern that matches no file yet is refused.

### Shared types and interfaces

`server/src/core/`, and `sessions.ts`, `runs.ts`, `nodes.ts`, `starting.ts` and `background.ts` in `server/src/app/`, hold what several parts need from each other. A type that only one part uses belongs to that part.

- **Names.** Fields of data keep their `snake_case` names, because the API, the JSON in the database and the executor use the same. Functions, methods and parameters are in `camelCase`. A value that is missing is `null`, never `undefined`.
- **Data from outside** has a Zod schema with the name of its type, such as `Session`. Make a value with `create(Session, {...})`, which fills in the defaults, read JSON with `readJson(Session, text)`, and change a value with `change`. A session changes only with `changeSession`, which also checks the step from one state to the next. Values are frozen. Data that our own code makes has a plain type.
- **Time** is a text from `timeOf`, always in UTC with milliseconds, so times sort as text. `Time.parse` refuses a time without a zone.
- **Length of a text:** `textOf(1, 100)` and `countCharacters` count an emoji as one character. `length` and `max` of Zod do not.
- **Errors** have the words of the Python ones. `NotFoundError` stands for `LookupError` and `InvalidValueError` for `ValueError`, also when data breaks a rule. `ExpectedError` stands for what Python catches as `LookupError`, `ValueError`, `OSError` or `RuntimeError`. `StoppingError`, `StartRefusedError`, `UnsavedFailedStartError` and an error of the database are not among them. The code that talks to the executor turns its `ExecutorError` into these errors, and every kind without a class of its own into `ExecutorFailedError`. Code that uses files of the server, such as `ServerDisk`, `CheckLogs` and the saved log, turns an error of `node:fs` into an `ExpectedError` too. Only the check of the free space fails with `DiskFullError`.
- **Database calls are synchronous.** A function that decides and writes does both inside `transaction`, without `await`. A `transaction` inside another one joins it. A function that returns a promise does not compile there, and neither does an asynchronous `saveWith` or `endRun`.
- **Calls to the executor return promises** and go through `executors.of(nodeId)`. Before a node is recovered, calls about its containers, images, free space, load and usage limits fail with `NodeUnavailableError`. `ceiling`, `isImageOld`, `workspaceProblem` and `signInMark` work before it, as in Python, because they only read. Git, files, GitHub and the search for secrets only need a connected executor, so a job that has to wait for the recovery before it touches them does that itself. `isAvailable` never fails: it answers `false` before the recovery, and also when the executor is gone. Only the recovery gets `ExecutorsForRecovery`, which does not wait for that. Between the last look for a cancel and the sending of `start` there is no `await`, also not in the code behind `executors`. After a call with a signal fails, look at `signal.aborted` first.
- **`lookAt`** answers `exists` only for a folder, not for a file.
- **The stop** has one deadline, the one of the first `stop`, on the clock of `performance.now()`. Each `stop` returns it.
- **`Place`** of a workspace has the id from `workspaceId(session)`. In a run that is the id of the run, because its sessions share one. `clone` creates the folder.
- **`cancelling`, `archiving` and `ending`** of a session come from the table of waiting actions. Save them through `ActionRepositoryPort`.
- **`mayStillRun`** answers `true` when the node does not answer, so the run waits. It fails when Podman answers but the containers cannot be listed.
- **Locks.** `hold` of a `Lock` takes it in the same step if it is free, and otherwise waits in line. `Locks` has one for each key. The waiting line has no priorities: a stop that must let a report pass looks again when it has the turn, lets go and waits again. All parts use the one `logTurns` of `SessionHost`. The turn of a session comes before the turn of its log: the other way round, two locks of the same kind, or the same lock twice fail at once with `LockOrderError`. Work that goes on by itself starts with `spawn`, which begins it a moment later, outside an open transaction and without the locks.
- **Background jobs** run until their signal stops them. Use `repeat` for the wait and `guarded` for each look, so that one failure does not end the job.

Differences from Python on purpose are in [`wanted.md`](../server/moved/wanted.md), and mistakes that are carried over in [`python-mistakes.md`](../server/moved/python-mistakes.md).

### The start and the stop

`node server/src/start/main.ts --host 127.0.0.1 --port <port>` starts the whole server, with the settings of the Python backend. With `doctor`, `prototype-link` or `update-kinds` as the first argument it runs that command instead (`commands.ts`). `joinSessions`, `joinRuns`, `joinJobs` and `joinServer` in `server/src/start/` make each part once and give it to the others. `joinRemoteAccess` in `remote.ts` does the same for the connection from other devices. GitHub and updates are not joined yet.

- **The loop**, `NodeLoop` in `server/src/app/nodeLoop.ts`, does one job after another, once a second: it looks at Podman, watches the sessions, keeps the database, fetches branches, moves the runs on, starts the checks, carries out saved actions and cleans up containers. Some of them have a longer interval. A job that fails does not stop the others. Work that must not overlap with these jobs goes here.
- **The jobs beside it** keep the computer awake, try lost connections again, read the limits and measure the agents. They may overlap with everything.

- **The start** checks the settings and looks for Git, then locks and opens the database, and starts the executor. It serves after the first look at Podman, or after 10 seconds. A refused start shows only its reason.
- **The stop** refuses new agents, then waits for the open requests, closes the port for other devices when their requests are answered, and waits for the loop and the jobs beside it, and the starts and stops of agents, in this order. Then it closes the database before it ends the executor. Otherwise a working agent would be saved as waiting, only because its executor is gone.
- **An accepted cancel or archive** still ends the agent during the stop. If Podman fails or the time is over, the action stays saved for the next start. Work that the stop must wait for calls `holdStop` of the start gate at once, not when its turn comes.
- **The port for other devices** opens after the start of the server, if remote access was on. The stop ends a build of the pages at once. When it closes the port, it refuses every later change of remote access, so that a late request cannot open the port again.
- **The deadline** is 60 seconds after the first signal, or `--stop-seconds`. Then the server leaves as in a crash, and the next start recovers what was cut off. The executor gets up to 5 seconds more, which fits into the 70 seconds that `scripts/supervisor.mjs` waits. The stop waits at most 10 seconds for a look at Podman, but up to the deadline for a container that the look is stopping.

`backend/models/server_stop_model.py` tries every order of these steps. Change it before you change the order.

### Endpoints

The endpoints are in `server/src/api/` and in `feature.ts` of each feature. Copy the example of the kind you need:

| Kind                              | Example                                                                                                                              |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| An answer without input           | [`health.ts`](../server/src/api/health.ts)                                                                                           |
| A list that the page narrows down | `listRuns` in [`runs.ts`](../server/src/api/runs.ts)                                                                                 |
| A download                        | `artifactContent` in [`sessionReading.ts`](../server/src/api/sessionReading.ts), with [`download.ts`](../server/src/api/download.ts) |
| An action with a JSON body        | `acknowledgeStop` in [`sessions.ts`](../server/src/api/sessions.ts)                                                                  |
| A live stream                     | `stream` in `sessions.ts`, with [`liveEvents.ts`](../server/src/api/liveEvents.ts)                                                   |
| An upload                         | `reply` in `sessions.ts`, with [`forms.ts`](../server/src/api/forms.ts)                                                              |

- **Describe** it with `createRoute` and `operation({ name, method, path })`. `name` is the name of the Python function, because the pages' types contain it. Take the input with `c.req.valid`. Add `INVALID_INPUT` to the responses when there is input.
- **Name** each schema that Python names, with `named('Session', schema)`. [`sessionSchemas.ts`](../server/src/api/sessionSchemas.ts) does this for the types of sessions and events in `core/`, [`runSchemas.ts`](../server/src/api/runSchemas.ts) for runs, and [`answers.ts`](../server/src/api/answers.ts) for the rest. A schema that differs between a request and an answer needs two names, as in Python.
- **Body:** always use `jsonBody`, which makes it required. Without that, a request without a `Content-Type` skips the check.
- **Query and form values** arrive as text. Wrap the schema of a number in `numberFromText`. Wrap a yes or no in `yesOrNoFromText`.
- **An id that a page makes itself** has no dashes. Wrap its schema in `idWithOrWithoutDashes`, also where the page asks for it again.
- **A value that may be null** in a query, or as the whole answer, is `orNull(schema)`. `.nullable()` there gives a wrong description. Inside a named schema both work.
- **Errors:** `httpErrors([[NotFoundError, 404]], () => ...)` gives an error its status, and the first line that fits counts. An action that is missing its target or is refused uses `MISSING_OR_REFUSED`: 404 and 409. The pages read `{"detail": ...}`. Any other error is logged and answers 500.
- **Live stream:** look at the session before its events, or the last event can get lost. End when `stream.aborted` or the server stops. Each event has an id, and the browser sends the last one as `Last-Event-ID` after a lost connection.
- **Upload:** never give the form's schema to the route, because Hono would then read the whole form into memory. Refer to it with `reference`, and read the form with `withForm`. It writes the files to a temporary folder, stops writing at the limit, and deletes the folder when your function ends.
- **Who may ask:** [`visitors.ts`](../server/src/api/visitors.ts) has one line for each endpoint. `createApi` fails for an endpoint without a line, so decide there first. All endpoints of Python have theirs. `EVERYONE` checks nothing more: behind the gate for other devices only connected ones get that far, but on this computer a page of another site can send such a request too.
- **Compare with Python:** add your routes to [`apiSchema.ts`](../server/src/start/apiSchema.ts), delete their lines from [`missing-paths.txt`](../scripts/server-api/missing-paths.txt), and run `npm run check:server-api`. It fails when an endpoint or a limit of a field differs, or when the types for the pages would change. Never add a line to that list, except for a new endpoint of the Python backend.

### The database

`server/src/database/` holds the database of the TypeScript server. `openDatabase(file)` refuses a file that another program made, takes the lock, waiting for at most half a second, and applies the migrations.

A repository is a class that gets the `Database` and has the interface of `core/repositories.ts`. `artifacts.ts` is the shortest example:

```ts
addArtifact(artifact: Artifact): void {
  this.#database.run(sql`INSERT INTO artifacts ${inserted(artifact)}`);
}

listArtifacts(sessionId: string): Artifact[] {
  return this.#database
    .all(sql`SELECT ${ARTIFACT_COLUMNS} FROM artifacts WHERE session_id = ${sessionId} ORDER BY created_at, id`)
    .map((row) => read(Artifact, row));
}
```

- **Queries** are written with `sql`. A value in `${}` is sent beside the query and never becomes a part of it. Another `sql` text in `${}` becomes a part. A boolean is saved as 0 or 1, so compare with `=== 1` when you read it.
- **Columns** are always named. `sql` refuses `SELECT *` and `RETURNING *`: a later version may add a column, and the version before must still read the table after a rollback. `columns` writes a list of names, `inserted` the names and values of a new row, and `assigned` the part after `SET`. `oneOf` writes the list after `IN`.
- **Calls:** `all` returns rows, `get` one row or `undefined`, and `run` the number of changed rows. All of them block Node, so a query must be short.
- **A transaction** is needed as soon as two statements belong together. An error rolls back the outermost one. Inside one, catch only an error of a single statement for which `isConstraintError` is true. If you catch an error of an inner `transaction`, what it wrote before the error is saved. After an error such as a full disk, SQLite ends the whole transaction, and every later call in it fails.
- **A repository that offers `transaction`** extends `TransactionalRepository`. One transaction covers all repositories of the same `Database`.
- **Rows** are checked when they are read, with `read` and the Zod schema of the type. Sessions come from `SESSION_COLUMNS` and `rowToSession`, also in a query of another repository.
- **Backups** go through `DailyBackups` of `backups.ts`, and so does `compact`, because the two must never run at the same time: compacting would block the server until the copy is done, and fail after 5 seconds. Do not call `compact` or `backupTo` of a repository directly.
- **Errors:** `isConstraintError` tells a broken `UNIQUE`, `CHECK` or foreign key from other errors, `isForeignKeyError` only a broken foreign key, and `isDatabaseError` an error of SQLite from others. Only `database.ts` imports `node:sqlite`.
- **Tests** use a real database: `emptyDatabase()` or `storedSession()` of `src/test/storedSession.ts`.
- **The files.** Never open the database or its lock file with `node:fs` in the server. On macOS and Linux, closing such a file frees the locks that SQLite holds on it in the same process.

#### A later migration

Until the server takes over, change `001_start.sql` through its keeper. After that it never changes. A migration is then a file with the next number in `migrations/` and an entry in `MIGRATIONS`. Its `needs` is the newest migration that a version must know to open a database with this one:

| The migration                                   | `needs`                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Adds something that older versions can ignore   | The oldest migration whose version can still work with the database, often `001_start.sql`         |
| Changes what the version before reads or writes | Itself, so no older version opens the database                                                     |
| Removes a table or column                       | The migration of the version that stopped using it. If that version had none, give it an empty one |

A version that does not know a migration in the database looks at its `needs`. If it does not know that one either, it refuses to start.

A test fails as soon as there is a second migration. Before you replace it, build and test these steps:

1. Copy the database before a migration runs, and keep the newest three copies, as `copy_before_update` did in Python.
2. Try the new version on a copy of the database before an update switches to it, as `SPEC.md` promises.
3. Run a removal only if the version that is installed now knows its `needs`, and keep removals apart from other migrations. One update can bring both the version that stops using a column and the migration that removes it. Until the removal runs, the new version works with the old column still there and keeps filling it.
4. Install the code that reads a new value in an old column one update before the code that writes it, and give a new required column a default.
5. In CI, start the version before on a migrated database with new data, and save with it.

## Doctor

`npm run doctor` prints one line per check, `OK`, `WARN` or `FAIL` with the fix, and exits with `1` when a check fails. It starts no Podman machine, creates no database and applies no migration. For the sign-ins it runs a short-lived container from the session image, as `npm run auth:status` does, which creates a provider volume that is missing.

| Check                     | Fails when                                                                                                                                                    | Warns when                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| git                       | Git is missing                                                                                                                                                | –                                                                                                                                                     |
| podman                    | Podman is missing, does not answer, or is not rootless                                                                                                        | –                                                                                                                                                     |
| session memory            | –                                                                                                                                                             | a session's memory limit (`NIGHTDOKK_SESSION_MEMORY_MB`, 4096 by default) is more than the Podman machine has; skipped on Linux, which has no machine |
| container disk space      | –                                                                                                                                                             | less than 5 GB is free where Podman keeps containers and images, on macOS the disk of the Podman machine                                              |
| session image             | the image is missing, or was not built from the current `containers/`                                                                                         | –                                                                                                                                                     |
| database                  | it cannot be read and written, or its migrations differ from the code's                                                                                       | it does not exist yet, or another write keeps it busy                                                                                                 |
| backups                   | the last one failed, also while daily backups are off, or they are on and the newest is older than yesterday (UTC) and Nightdokk is running, or there is none | the newest is old but Nightdokk is not running, or a file is named for no real past date                                                              |
| sign-ins                  | no provider is signed in                                                                                                                                      | one provider is signed out                                                                                                                            |
| backend and frontend port | –                                                                                                                                                             | port `8000` or `5173` is held by another program, named with its PID, or by Nightdokk from another checkout                                           |

The sign-ins are checked only in an image that passed its check, because that run mounts the provider logins, read-only. A check that needs an earlier one is a warning, `not checked`.

For programs, `--json` prints `{"checks": [{"name", "status", "message", "fix"}]}`, where `status` is `ok`, `warn` or `fail` and `ok` has no `fix`:

```sh
npm run --silent doctor -- --json
```

## Several copies at once

Copies in different worktrees can run side by side. `npm start`, `npm run demo` and `npm run backend` use port `8000`, or another free port when it is taken, and print the address. The site of `npm start` and Vite move on from `5173` in the same way. The browser tests always use free ports.

To choose the backend port for `npm run frontend` yourself, set `NIGHTDOKK_BACKEND_PORT`. The Playwright layout suite reads `NIGHTDOKK_FRONTEND_PORT`; `scripts/ports.mjs` sets it to a free port, so set it only to choose the port yourself.

## The built site and the dev server

`npm start` builds the product, the prototype and the gallery, and serves that build. It takes several seconds, and a later change in the checkout does not reach the running app. A [restart of the backend](#restarting-the-backend) builds the site again.

To work on the frontend, run the backend and Vite in two terminals. Vite shows each change at once:

```sh
npm run backend
```

```sh
npm run frontend
```

If the backend printed a port other than `8000`, start Vite with `NIGHTDOKK_BACKEND_PORT` set to it. `npm run demo` also uses Vite. Set `BROWSER=none` to start any of them without opening a browser.

## Prototype and gallery

The prototype is the planned UI with mocked data from `frontend/src/mocks/`; it never calls the Control Plane. `npm run prototype` opens it at `/prototype.html`, and the `prototype` configuration in `.claude/launch.json` starts Vite with `--mode prototype`, which opens it at `/`. New features are built there first and move into the product one at a time; [`frontend/src/prototype/README.md`](../frontend/src/prototype/README.md) has the rules.

The gallery, `npm run gallery` at `/gallery.html`, shows every shared component of `frontend/src/ui/` in each of its states. Code that only the gallery uses is marked `@galleryOnly`, so knip still finds what the app does not use.

### The prototype on another device

`npm run prototype:share` builds the prototype of the current worktree without the product and the gallery, serves only those files on a free port of the computer's home network address, and prints a link. Open the link on a tablet or phone on the same network and press **Connect**. Several worktrees can share at the same time.

- A link works once and connects the browser it was opened in. For another device or browser, run `npm run prototype:link` in the same worktree. Opening a link without pressing **Connect** does not use it up, so a link preview in a chat is harmless.
- A connected browser keeps its access for 30 days at most, and only while the command runs. Codes and devices are kept in memory, so stopping it ends the access.
- Without access every address answers with the same short refusal. The server has no Control Plane behind it, and the Control Plane does not know its cookies.
- The build does not follow later changes in the code: stop the command and run it again.
- It uses plain HTTP, so anyone on the network can read the traffic. Use it only on a home network you trust. Browsers allow the microphone (dictation) and the copy buttons only on HTTPS and `localhost`, so they do not work there. `crypto.randomUUID` is missing there too, so use `newId` from `frontend/src/domain/newId.ts`; ESLint checks it.

The rules for links and devices are in `backend/src/nightdokk/features/connected_devices/`, and the check of every request is in `device_gate/` next to it.

## Nightdokk on another device

`npm start`, then open **Settings → Remote access** on the computer, turn it on and press **Connect device**. Scan the QR code with a tablet or phone on the same network, or open the link there, and press **Connect**. How it is protected is in the [specification](../SPEC.md#26-remote-access).

- An installed version has its site already. In a checkout, turning it on builds the same pages as on the computer, which takes several seconds. The build does not follow later changes in the code. Restarting Nightdokk builds it again and keeps the devices.
- It stays on after a restart of Nightdokk, and connected devices keep working. Turn it off in Settings when you no longer need it.
- The macOS firewall may ask whether Python may accept incoming connections: allow it.
- The limits of plain HTTP are the same as for [the prototype](#the-prototype-on-another-device).

## Mock demo mode (no Podman or provider credentials)

To try the backend API without Podman or real CLI credentials:

```sh
npm run demo
```

This runs `backend/demo/server.py` (temporary SQLite DB, temporary Git repos, simulated responses of `claude` and `codex`; `audio_notifications` is disabled), waits for `http://127.0.0.1:8000/api/health`, then launches Vite and opens **[http://localhost:5173](http://localhost:5173)**.

Interactive API docs are available at [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) (opening `http://127.0.0.1:8000/` directly returns `404 Not Found` because port `8000` serves only the API).

Useful simulated prompts:

- `Wait for my reply` — pauses in `waiting_input` to test replies and file uploads.
- `Capture a screenshot` — writes a sample PNG artifact.
- `Read the worktree` — verifies that the selected worktree was cloned.

The new server has such a demo too: `NIGHTDOKK_BACKEND_PORT=8100 node server/src/test/demo/main.ts` starts it on port 8100. It needs neither Python nor Git, its second worktree is `feature/demo`, and it has no `/docs`. `npm run demo` starts the Python one until the move ends.

## Processes that tests start

A backend test run fails when a process that it started is still alive at its end, and ends that process. A separate watcher (`backend/tests/leftovers.py`) does both, also after pytest is interrupted or killed. It looks only at the run's own processes: those with their working directory in the run's temporary folder, and those that inherited the run's environment mark. So a test that starts a program with another working directory must not clear its environment.

A test that starts Nightdokk itself gives it its own process group and ends the whole group, as `npm start` does.

## Session rules test

`backend/tests/test_session_rules.py` runs the real session code in many situations and checks that a few rules always hold, such as "a cancel wins" and "no session waits for ever". It works like the layout tests: the lists say what to try, and one shared test tries it.

| To cover                                      | Add a line to                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------------- |
| a new state of a session                      | `SITUATIONS` and `MOVES`                                                                |
| something new that a person or Nightdokk does | `ACTIONS`, and the situations where it can happen                                       |
| something new that an agent prints            | `OUTPUTS`, and `FakeProvider` in `backend/demo/fakes.py` when it does not know the line |
| a new call that can fail                      | the fake in `session_world.py`, and `CALLS`                                             |
| proof that the test notices a mistake         | `BREAKS`                                                                                |

It tries every order of two actions with one switch between them, every two failures during one action, and a stop of Nightdokk before every external call, transaction, lock and wait. Hypothesis generates longer stories. Podman, Git, the agent and the clock are fake. A stop is an exception in every thread, so a real kill of the process, or one inside a transaction, is not covered.

The server has the same rules in `server/src/app/sessionRules.test.ts`, `sessionStories.test.ts` and `sessionRulesBroken.test.ts`. The lists are in `server/src/test/sessionRules.ts` and `ruleSweeps.ts`, the outputs in `sessionStories.test.ts`, and the breaks in `sessionRulesBroken.test.ts`. To stay short, a usual run tries every fifth switch, failure and stop, and 200 stories with a fixed seed. Before a change to how sessions start, stop or recover, try all of them, with 25,000 new stories. That takes several minutes:

```bash
cd server && PROPERTY_PROFILE=deep npx vitest run src/app/sessionRules src/app/sessionStories
```

## Trials with real Podman

A trial loads the real parts with pretend agents, looks for mistakes that fast tests cannot show, and says in plain words what it found and how long the requests took. It takes some minutes, so neither `npm run check` nor CI runs it. It needs the [session image](#session-image), but no sign-in and no internet.

- `npm run trial:executor` loads the executor alone. It starts agents, cancels them while they work and while they start, kills and freezes the executor, and checks that every line arrived and that nothing is left.
- `npm run trial:server` loads the whole server, without GitHub and without access from other devices. It cancels sessions in the middle of their start, kills the server while agents work and while it ends three agents, and stops it while agents work and while Podman hangs. Meanwhile it asks for pages all the time and measures how long they take.

The server accepts only sessions of real AI programs, and the executor gives those the volume with your sign-in. So the trial takes the provider out of every order, and its own `podman` on the `PATH` refuses a command that names such a volume. The same program lets Podman hang for the trial alone.

In `trial:server`, each agent prints 46 lines a minute, 7 at a time. That is the busiest minute and the busiest second of a real Claude session of 1,800 lines, measured on 2 January 2027. A long recording of Codex or Antigravity with times is still missing. The agents of `trial:executor` print up to 100 lines a second, because the executor does not save them. The server saves far fewer on a Mac, see the [known issues](./known-issues.md).

The log of the server stays in a folder of its own for each trial, in `nightdokk-trial-logs` in the temporary folder of the computer.

The trials ran on macOS. On a new computer with Linux, such as Fedora, run them once before the first real session, after `npm run setup` and with the session image:

1. `podman info --format '{{.Version.Version}} {{.Host.LogDriver}}'`, and note the answer: the order in which logs are read was checked with Podman 6.2.1.
2. `npm run trial:executor`. Its last scene, 80,000 lines at once, shows whether a log is read whole.
3. `npm run trial:server`.

Each has to end with "The trial found no problem." Podman has no machine there, so the free memory is that of the computer.

`-- --agents 20` changes the number of agents from 10. Starting a container costs Podman more memory the more containers run: 20 agents use up a Podman machine with 4 GB. A trial stops itself when less than 1,000 MB are free. It ends and removes only what belongs to its own folder, also after Ctrl-C, which takes up to a minute. If the trial itself was killed, the next start of either trial does that first.

## Property tests

A property test states what holds for every input, and the library looks for an input that breaks it: [Hypothesis](https://hypothesis.readthedocs.io) in the backend, [fast-check](https://fast-check.dev) in the frontend. They are for the pure logic of the product: parsers, validation, state changes, ordering. They use no database, process or rendering, so they stay fast. The domain logic of the prototype gets them too, because the product will take it over as it is. Mocks get none.

`npm run check:property-tests` fails on a module without one:

| Module with logic                                                                                                   | Its property test                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/src/nightdokk/core/`, `adapters/providers/`, `features/*/models.py`                                        | `backend/tests/properties/test_<path under nightdokk, with _>.py`, such as `test_core_state_machine.py`: it imports the module and uses `@given` or a `RuleBasedStateMachine` |
| `server/src/core/`, `server/src/providers/`, `server/src/features/*/models.ts`                                      | as for `frontend/src/domain/`, also before anything imports the module                                                                                                        |
| `frontend/src/domain/`, once `src/main.tsx` or `src/prototype/main.tsx` imports it, directly or through other files | `<module>.property.test.ts` next to it: it imports the module and calls `fc.assert`                                                                                           |

A module has logic when it has a function: declarations, stubs and constructors alone need no test. In TypeScript a constructor counts as logic when it does more than store plain values or pass them to `super`. Type-only imports do not count. The check reads which module a test imports, not how much of it the test covers.

`PROPERTY_PROFILE` sets how many examples each test tries:

| Profile               | Examples | Runs in                                                           |
| --------------------- | -------- | ----------------------------------------------------------------- |
| `quick`               | 10       | the commit hook, `npm run test:properties:quick`                  |
| `normal`, the default | 100      | `npm run check` and CI                                            |
| `deep`                | 5,000    | `npm run test:properties:deep`, on demand; it takes over a minute |

Hypothesis keeps the inputs that failed in `backend/.hypothesis/`, which Git ignores, and tries them first the next time.

## Design models

A design model in `backend/models/` is a small program that tries every order of the steps of a design, with failures, and checks that its guarantees hold. It imports none of the application's code, so it shows that the design is right, not that the code follows it. The tests in `backend/tests/` check the code.

`npm run test:models` runs the models. It takes over a minute, and a change to the application's code cannot change its result, so `npm run check` leaves the models out. CI runs them when `backend/models/`, `backend/pyproject.toml`, `backend/uv.lock` or `backend/.python-version` changes, or a file that [starts every job](#ci). The `modeling-a-design` skill says how to write one.

## API types

[`schema.ts`](../frontend/src/api/schema.ts) holds the frontend's types for the API and for live events, generated from the backend's OpenAPI schema and event payload models. After changing an endpoint, a model it returns or a payload, run this and commit the file:

```bash
npm run api-types
```

`npm run check:api-types`, part of `npm run check`, the commit hook and CI's Repository checks job, fails when the two disagree. Never edit the file by hand. A new payload or field also fails `tsc` until the live event checks in [`events.ts`](../frontend/src/api/events.ts) cover it.

## Messages to the executor

The TypeScript server will leave Podman, Git and the files of sessions to a Python process, the executor in `backend/src/nightdokk/executor/`. It answers every message that `messages.py` lists. Nothing starts it except the tests.

- **Where they are described.** [`messages.py`](../backend/src/nightdokk/executor/messages.py) has the list of methods. The messages are there, in `git_messages.py`, `github_messages.py` and `code_messages.py`. After a change, raise `PROTOCOL` in `fields.py`, run `npm run executor-messages` and commit `messages.schema.json` and `messages.ts` in `server/src/executor/`. Never edit those two by hand. `npm run check:executor-messages`, part of `npm run check`, the commit hook and CI's Repository checks job, fails when they are out of date.
- **Examples.** [`executor_messages.json`](../backend/tests/fixtures/executor_messages.json) has valid and broken messages, with the answer written by hand. The tests of both sides read it. Zod ignores a keyword of JSON Schema that it does not know, so a keyword fails the server's tests until an example breaks it and both sides refuse that example. A rule for a value belongs in a named type in `fields.py`, because a validator never reaches Zod.
- **Ports.** `npm run check:executor-messages` also compares the ports that stay in Python with the messages. It fails when a method has no message, or when a parameter or an answer no longer matches. [`executor_port_table.py`](../backend/src/repo_checks/executor_port_table.py) says which message belongs to which method, what differs and why, and which ports need no message. Every `Protocol` class in `backend/src/nightdokk/` has to be there.
- **How they travel.** One JSON object per line, at most 8 MiB, over the standard input and output of the executor. Its first line is `hello`. Each request has an id, and its answer is a result or an error with a kind. Some methods send lines before the result. A long line travels in pieces.
- **Cancel.** The answer still comes after a cancel. For Git in a folder it says what was done. A cancelled push, refresh of a project copy, GitHub call or search usually fails, but it succeeds if it was done at that moment. After a failure GitHub may have done the work too. `git.added_by_branch` and the search of a branch stop before the next Git command that reads the branch.
- **Pause.** After `{"pause": id}` a request sends no more lines until `{"resume": id}`, so an agent that prints quickly cannot fill the memory of the server. `connection.ts` sends both while a promise from `onLine` is open, and `linesOf` in `lineStream.ts` gives one while more than 4 million characters wait.
- **The end.** When one side ends, the other notices that the connection closed. The executor then lets its running work finish for 10 seconds (`--finish-seconds`), tells the programs it started to stop, and ends after 10 more seconds at the latest. It never kills a Git that writes only in your folders, because that leaves lock files behind. It kills `gh`, gitleaks and its installer, a push, the fetch of a project copy, and `git.new_subjects` and `git.has_work`, which only read, at once, because they can hang. They leave no lock in your project. A killed installer can leave a folder `.tools/.gitleaks-…` in the checkout. The executor holds `executor.lock` in its data folder until then, so a new executor on that folder says `hello` only after the old one has ended. In the server every waiting request fails with "Podman is not responding". The same happens after a message that cannot be read.
- **Paths.** A message names a session, a check or a project by its id. Only a field whose description says so holds a path, and it belongs to the computer of that executor.
- **Two folders of a project.** A Git message says `owner` for the folder that you chose, or `copy` for the copy that the executor fetches from GitHub for runs. A message that has only the id of a project says in its name or its description which folder it means.

The code in between:

- **In Python,** `git_answers.py`, `remote_git_answers.py`, `github_answers.py`, `secret_answers.py`, `file_answers.py`, `container_answers.py`, `log_answers.py`, `node_answers.py` and `code_answers.py` answer the messages with the adapters that the Python server uses too. `--data` names the folder that holds `sessions/`, `artifacts/`, `uploads/`, `searches/`, `projects/` and `sign-ins/`, and `folders.py` turns an id into a folder there. `--gitleaks-installer` names `scripts/security/gitleaks.mjs`. The executor runs it at the start, and again each minute until gitleaks is there. Without this option the search for secrets is never ready. A new message needs a line in `handlers` of its file, and the executor does not start if the types there are not those in `messages.py`.
- **In the server,** `NodeExecutors` in `server/src/executor/` gives the executor of a node, `lineStream.ts` turns the lines of an answer into an `AsyncIterable`, and `ownErrors.ts` turns the kinds of errors into the errors of `core/errors.ts`.
- **Without the executor,** four files in the same folder start programs themselves: `updateCommand.ts` runs `npm run update`, which has to go on after the server and the executor have ended, and `pageBuild.ts` builds the pages for your devices. `localHost.ts` runs the programs that the doctor asks, such as `podman info`, because the doctor also has to work next to a running executor or without one. `sleepGuard.ts` keeps a Mac awake.
- **Tests.** The tests of Git, GitHub and the search in `backend/tests/` take the fixture `vcs`, `remote_git`, `github_of` or `real`, so they run twice: with the adapter directly and through the process. Tests that replace a part of the adapter run only directly. For GitHub, a small program named `gh` gives the prepared answers. The tests of containers do the same with the fixture `node_of`. There the process starts a small program named `podman` (`podman_program.py`), which asks the fake Podman of the test.

The code that uses these messages has to follow these rules:

- **Files.** Compare `version` between the pieces of a file. When it changes, the file was replaced during the download, so start again.
- **Secrets and forbidden phrases.** `secrets.find_in_branch` and `git.added_by_branch` read the branch one after the other. Compare the `head` of both answers, and fetch the branch only with that commit as `checked`.
- **Time limits.** The client waits for an answer without a limit. Each caller needs its own.
- **A new start.** `keepExecutor` starts the executor, and starts it again after it ends: after 1, 5, 15, 30 and then every 60 seconds, and from 1 second again if it was ready for a minute. A start without a greeting within 60 seconds is given up. Until the new one is ready, every request fails with "Podman is not responding", so no session fails because of it.
- **An executor that no longer answers.** No request has a time limit, because a clone may take long. Instead `keepExecutor` sends an `executor.echo` without lines 10 seconds after the last answer to one. A long command does not hold up that answer, because each request has its own thread. After 60 seconds without an answer the connection ends, and every waiting request fails as above. The executor then has 30 seconds to finish. If it still runs, `keepExecutor` freezes it, looks up the programs it started, ends those too, and starts a new one. Programs in its own group are asked to stop, so Git removes its lock files. Those with a group of their own, such as a push, `gh` or the search for secrets, are killed, as in the normal end. If `ps` fails or takes over 5 seconds, these run on until they end by themselves. These 30 seconds count after every end, also when the server stops. A process that even the system cannot kill, such as one stuck on a dead network disk, holds up the new start and the stop of the server, because it still holds the data folder. All these seconds count only while the computer is awake.
- **Folders of projects.** The executor forgets them when it ends. `keepExecutor` names them all before it lets anyone else ask. Whoever saves a project writes it to the database first and then sends `setFolder` without an `await` in between. The executor answers requests at the same time, so wait for that answer before the next request about the project. If that fails with `NodeUnavailableError`, the next start names the folder. A project without a folder gives the kind `not_ready`, which the server also treats as "Podman is not responding". Methods that start with `secrets.` use this kind only for a search that is not ready, and give `node_unavailable` for an unknown folder. The server turns the first into `SearchNotReadyError`. Wait and try again after it, because the search is ready only a moment after each start.
- **Logs of containers.** `readLines` leaves out the first `after` lines and gives each of the others with its line end. The executor keeps no position, so after an error open the saved log again and ask for the lines after the saved offset. In a followed log Podman's own errors come as lines too, right before the error. An ended log comes whole or not at all. A followed line of more than 80 million characters comes in parts, each as a line of its own. The first part is already over the limit for the output of a session, so the session ends there. A local check gets several lines. The iterator ends only when Podman says that the log is over. A cancel or a lost executor is always an error, so it never looks like the end of an agent. Whoever leaves the loop early gets no error, as in Python. `max_bytes` belongs to the log of an ended container and counts from its first line.
- **GitHub.** After a lost answer, a cancel or the problem `unreachable`, GitHub may have done the work. So call `github.find_pull_request` before `github.open_pull_request`, and read the comments before `github.answer_comment`. A second `open` or answer could appear twice. `git.push` can be repeated.
- **Logs of checks.** Of a log over 1,048,576 characters, `github.read_check_log` sends only the part before the end of its last `##[error]` line, and at most that many characters. `failedLog` shows the same as with the whole log, unless nearly all of it is times and colors.
- **Containers.** A failed `create` removes what it made. When that cleanup fails too, or the executor ends during a `create`, a container that never started can stay. It has the id of its attempt as a label, so `list` shows it. Start it only if `network_open` is true, because the cleanup may have removed its proxy. Otherwise discard it. A failed `start` removes nothing. Discard the container after it, but look at it first when the error is "Podman is not responding" or "Podman did not finish in time", because the agent may run.
- **Settings of containers.** The executor reads `NIGHTDOKK_SESSION_CPUS` and `NIGHTDOKK_SESSION_MEMORY_MB` from its environment. It makes the instance id of its containers from the path of its data folder, so a moved folder no longer finds them.
- **Attachments.** The pieces of `writeAttachment` go to `uploads/` first. The file appears under its name only after the last piece, and never replaces another one. A second upload with the same name fails until the executor starts again, so give each try a new name. `uploads/` and `artifacts/` have to be on one disk that knows hard links. The executor empties `uploads/` when it starts. In `searches/` it then deletes the texts of searches for secrets that were cut off, and nothing else. If that fails, it writes an error to the log and starts anyway. When the last answer is lost, the whole file can be there without an entry in the database.
- **Errors.** `errors.py` turns the exception classes of `core/` into kinds of errors. `files.read_artifact` raises `NoSuchArtifactError` when the file, or a folder on the way to it, does not exist. Every other problem with the file stays `failed`. Move those classes together with the Podman and Git code.

The tests in `server/src/executor/` start the real Python process from `backend/.venv`, which `npm run setup` creates.

## Code, project and data folders

By default a checkout is all three: the code that runs, the project `Nightdokk` that runs work on, and the place of `data/`. So each checkout or worktree has a database of its own.

To run other code with the same project and data, set `NIGHTDOKK_PROJECT_DIR` to the checkout that has them, and stop the Nightdokk that uses them:

```sh
NIGHTDOKK_PROJECT_DIR=/path/to/nightdokk npm start
```

- `npm start`, `npm run backend` and `npm run doctor` then use `data/nightdokk.db` in that folder, unless `NIGHTDOKK_DB_PATH` names another database.
- The frontend, the session image's `containers/` and the migrations still come from the folder the command runs in. Newer code updates the database schema, after [making a copy](#restoring-the-database-after-an-update).
- Keep the database at the same path. Nightdokk recognizes its running containers by that path, and it never moves or copies a database to a new place by itself.
- `npm run demo` ignores these settings. It makes a temporary repository and database each time.

## Restarting the backend

`npm start` and `npm run backend` can start the backend again without ending themselves. Its process id is in the line `Started server process`:

```sh
kill -USR1 <process id>
```

The new process runs the code that is now in the folder Nightdokk runs from, which after [an update](#updating-nightdokk) is not the checkout, and `npm start` serves pages built from the same code. The address of the site stays open meanwhile.

It also starts the backend again when the backend crashes, up to 5 times with growing pauses, so `kill -KILL <process id>` shows that. To end Nightdokk, use Ctrl+C.

[`scripts/supervisor.mjs`](../scripts/supervisor.mjs) starts it, and the [specification](../SPEC.md#5-session-states) says when it gives up.

## Showing every request

`npm start` does not print the requests that reach the backend, only its own lines, warnings and errors. To see the requests while you look for a fault:

```sh
NIGHTDOKK_REQUEST_LOG=on npm start
```

`npm run backend` and `npm run demo` print them.

## Updating Nightdokk

`npm run update` downloads the newest commit of `main` from the `origin` remote of the project folder and prepares it in a folder of its own, in `data/nightdokk.db.versions/` next to the database. Your checkout stays as it is, so it does not matter that it is behind or has changes. It tries the new version on a temporary copy of the database, and a version that fails there is not used. Nightdokk switches when everything is ready: a running one at once, a stopped one at the next `npm start`. If only the page changed, a running one shows the new page without a restart. Agents keep working. If the new version does not start, the old one comes back, unless the new one has already changed the database schema. The [specification](../SPEC.md#29-updating-nightdokk) describes each step.

After an update, `npm start` in the project folder starts the version it switched to, not the code of the checkout, also after a `git pull`. To get the newest version, update again. To run the checkout's own code:

```sh
npm start -- --here
```

This is refused while an update is not finished.

- The update builds the session image if it does not fit the new version. Podman must run during every update, because the update asks it for the image. Changed scripts of `npm start` are started by themselves. Only when the update changed its small outer process, `scripts/updates/keeper.mjs`, does it ask you to stop Nightdokk and start it again.
- `npm run update -- --status` prints the versions and the progress or result of the last update.
- The button **Update and reload** in Settings, Update, also on a connected device, starts the same update through `POST /api/updates/installation`, and `GET /api/updates/installation` reports it. It works when `npm start` runs Nightdokk.

- If `npm start` says that neither the new version nor the one before it starts, it tries both again and again. Install a corrected version with `npm run update` in a terminal when `main` has one. You can leave Nightdokk running meanwhile. Or go back by hand: [restore the copy of the database](#restoring-the-database-after-an-update).
- A version takes about 800 MB, and the command needs 2 GB of free disk space. A later update removes the versions that nothing uses.
- If a step of the installation fails or you press Ctrl+C, the new folder is removed and nothing else changes.
- If the running code has commits that `main` does not have, the command stops and prints the `--to` it needs to leave them.
- For an older commit of `main`, name it: `npm run update -- --to <commit>`. A version that does not know a migration your database already has is refused, and so is one that is too old to check the database before it starts.

To test a good update, one of only the page and three failed ones while a real container works, with a throwaway project, database and image (about 5 minutes and 2 GB of disk space, and it downloads packages that are not in the cache):

```sh
NIGHTDOKK_SMOKE_IMAGE=localhost/nightdokk-session:dev uv --directory backend run pytest tests/test_update_podman.py
```

CI builds no session image, so it skips this test. `tests/test_update_continuity.py` runs there instead: with a simulated container, it starts Nightdokk again with one more migration and checks that a working agent is followed to its end and that a connected device keeps its access.

## Database schema

[`schema.sql`](../backend/src/nightdokk/adapters/sqlite/schema.sql) is the schema that all migrations give an empty database. After adding a migration, run this and commit the file, so the pull request shows what changes:

```sh
npm run schema
```

[`test_schema.py`](../backend/tests/test_schema.py) fails in `check:backend` when the two disagree. Never edit the file by hand.

## Restoring the database after an update

Before an update changes the database schema, Nightdokk copies the database to `schema-<version>-<id>.db` in `backups/` next to it, or in `NIGHTDOKK_BACKUP_DIR`, and logs the path. `<version>` is the number or time that starts the name of the newest migration the copy holds, and `<id>` differs between sets of migrations, so two schemas never share a copy. The 3 newest copies are kept, whether `auto_backup` is on or not.

`npm run update` tries the migrations on a temporary copy first, and never puts a copy back by itself. To go back by hand, in the project folder:

1. Stop Nightdokk with Ctrl+C and wait until it has ended.
2. In the database's folder (`data/` by default), list the copies with their times, newest first. Take the oldest one that was made after Nightdokk last ran properly, in any version, also if only agents worked in it. Usually this is the copy from the time of the failed update. It holds all the work. Later copies come from versions that never started, and earlier ones miss work:

   ```sh
   ls -lt backups/schema-*
   ```

3. Find the commit of the old version. After `npm run update` it is `update.from.commit` in the output of this command. After a `git pull` it is the commit you had before:

   ```sh
   npm run update -- --status
   ```

4. Check out that commit and install its packages:

   ```sh
   git fetch origin
   git checkout <commit>
   npm run setup
   ```

5. Print the `<version>` and `<id>` that this commit knows. They must be the ones in the name of your copy. If they are not, first check the time of your copy again. If it is right, the old version ran on a database that a newer one had changed, for example with `npm start -- --here`. Then repeat step 4 with the commit of that newer version:

   ```sh
   names=$(git ls-files '*/migrations/*.sql' | awk -F/ '{print $NF}' | LC_ALL=C sort)
   echo "$names" | tail -1 | cut -d_ -f1
   echo "$names" | shasum -a 256 | cut -c1-8
   ```

6. In the database's folder, replace the database with your copy, such as `schema-006-1a2b3c4d.db`. Remove the `-wal` and `-shm` files too, or SQLite applies the newer changes to the copy:

   ```sh
   rm -f nightdokk.db-wal nightdokk.db-shm
   cp backups/schema-006-1a2b3c4d.db nightdokk.db
   ```

7. In the same folder, remove the record of the update. Without it `npm start` runs your checkout, which now has the old version. With it Nightdokk goes on with the new one:

   ```sh
   rm -f nightdokk.db.versions/state.db
   ```

8. Run `npm start` in the project folder. After a later `npm run update` it starts installed versions again.

Whatever was saved after the copy was made is lost. This includes removals: a device that you removed since then has access again, and remote access that you turned off since then is on again, so check both in Settings. If the update added no migration, there is nothing to restore.

## Commit hooks

[Lefthook](https://lefthook.dev) formats the staged files and then runs quick checks before each commit, the checks in parallel, in a few seconds. It checks the commit message, and before each push the branch name and the architecture. `npm install` in `frontend/` (which `npm run setup` does) turns the hook on for every worktree of the clone; `npm --prefix frontend run prepare` turns it on again.

| Before a commit                                                                                                          | Only in CI                                          |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| whitespace, conflict markers, a newline at the end of files, YAML and TOML syntax, CSS comments                          | pytest                                              |
| Ruff on the staged Python files, Pyright, import-linter, complexipy on the staged Python files, vulture on `backend/src` | Vitest, Vite build                                  |
| ESLint on the staged frontend and server files, tsc, dpdm                                                                | knip, because it fails on half-finished work        |
| project configs; feature folders, script tests and roadmap, when those files change                                      | Playwright layout tests                             |
| gitleaks on the staged changes                                                                                           | npm audit, pip-audit, gitleaks on the whole history |
| the architecture tables and the import check, when code or the model changes; they are redrawn and staged                |                                                     |
| the duplicate code check, when code changes                                                                              |                                                     |
| the property test check, and the property tests with few examples, when code changes                                     | the property tests with all their examples          |
| comments in Python and in `scripts/*.mjs`, when those change                                                             |                                                     |
| forbidden phrases, in the added lines, the new file names and the commit message, when your private list exists          |                                                     |
| the first line of the commit message; see [names](#names-of-branches-commits-and-pull-requests)                          | the pull request's title and description            |

### Forbidden phrases

The repository is about itself only: it must not mention certain other organisations, projects or people. The list of them is private, so it lives in a text file outside the repository, `~/.config/nightdokk/forbidden-phrases.txt`, or in the file named by `NIGHTDOKK_FORBIDDEN_PHRASES`. Write one word, phrase or name per line; `#` starts a comment and blank lines are ignored. To forbid something new, add a line. Without the file, such as in CI or on another machine, every check passes silently.

Matching ignores case, treats a space, a hyphen, an underscore and no separator alike (the line `Acme Rocket` finds `acme-rocket`, `acme_rocket` and `AcmeRocket`), and finds whole words only, so a short entry does not fire inside another word. Write an entry with its spaces; `AcmeRocket` as a line finds only `AcmeRocket`. The rule is [`nightdokk/core/forbidden.py`](../backend/src/nightdokk/core/forbidden.py), the one place that also loads the explanation and renders the report.

It runs in three places, each failing with the matched phrase, where it was found (file and line, the commit message, the PR title or description) and an explanation. The explanation is the whole content of a second private file, `~/.config/nightdokk/forbidden-message.txt` or the file named by `NIGHTDOKK_FORBIDDEN_MESSAGE`, so its wording stays out of the repository too; without it a short neutral sentence is printed. It never prints the list.

- A `pre-commit` job checks the lines a commit adds and the names of added files; a `commit-msg` job checks the message ([`repo_checks/forbidden.py`](../backend/src/repo_checks/forbidden.py)).
- In Claude Code, a `PreToolUse` hook in [`.claude/settings.json`](../.claude/settings.json), [`scripts/hooks/pr-forbidden-hook.mjs`](../scripts/hooks/pr-forbidden-hook.mjs), checks the title, the description and a `--body-file` before `gh pr create` or `gh pr edit` runs, and blocks the command.

The Control Plane applies the same rule to agents: before it fetches a step's commits from the agent's clone, it checks the new commits' messages, authors and committers, added file names and added lines on the host. On a match nothing reaches your repository, and the step starts again with the report as its input, counted in the round cap ([`SPEC.md`](../SPEC.md)). The list and the message file are never mounted into a container.

### Formatting

A commit does not fail over the formatting of a fully staged file: before the checks, [`scripts/hooks/format-staged.mjs`](../scripts/hooks/format-staged.mjs) runs Prettier (`frontend/`, `server/`, `scripts/` and the root `package.json`) and `ruff format` (Python) on the staged files and `git add`s them. `npm run check` and CI only check the format, because a container's clone may have no hook. A commit that changes nothing but formatting goes through empty.

A file staged only in part is never rewritten; only its staged content is checked. If that is not formatted, the commit fails: stage the whole file, or run `npm run format` and stage your lines again. Rewriting it would be unsafe: Lefthook puts unstaged changes back as a patch without context lines, so a formatter that adds or removes lines can move them to the wrong place with no error.

The formatting runs in Lefthook's `setup` step, the last moment when unstaged changes are still in the files. A failing `setup` step does not stop a commit, so the `format` job reports the failure. `npm run check:hook` tests this with the real Lefthook.

Before a push, the [branch name](#names-of-branches-commits-and-pull-requests) is checked, and a bad one stops the push. Then `npm run check:architecture` runs on the whole code, with its own tests, so an import that breaks the layer rules fails here, before CI reports it.

`.git-blame-ignore-revs` lists the commits that only reformat code. Run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once in your clone so `git blame` skips them (GitHub reads the file by itself).

In Claude Code, a `PreToolUse` hook, [`scripts/hooks/skip-hooks-hook.mjs`](../scripts/hooks/skip-hooks-hook.mjs), blocks a command that skips these hooks: `--no-verify`, `git commit -n`, `LEFTHOOK=0`, `LEFTHOOK_EXCLUDE`, or `-c core.hooksPath`. It reads the text of the command, so it does not see one hidden in a script.

The commands are in [`lefthook.yml`](../lefthook.yml). CI runs these checks too, the architecture check included, because `git commit --no-verify` skips the hook. It does not check branch names, which [GitHub](#names-of-branches-commits-and-pull-requests) does, or commit messages, which a squash merge replaces with the pull request's title and description. A container gets its own clone of a project, and a clone does not copy hooks: they run there only after `npm install` runs in its `frontend/`.

## Dependencies

Packages are installed only in versions released at least 7 days ago. A compromised release is usually found and pulled within days, so nobody here is the first to run it. The rule is part of the repository, so it holds on every machine and in CI:

- Python: `exclude-newer = "7 days"` in `backend/pyproject.toml`; `uv.lock` records it.
- npm: `min-release-age=7` in the `.npmrc` next to each `package.json` (the root, `frontend/`, `server/`, `docs/architecture/`).
- The agent image: its versions are [pinned by hand](#session-image), each at least 7 days old when it is picked. `npm install -g --before=<7 days ago>` in `containers/Containerfile` also refuses a newer `claude` or `codex`, because the image's npm is older than `min-release-age`.

CI installs from the lock files with `npm ci` and `uv sync --locked`, which fail when a lock file does not match. Never pass `--no-config` to uv, `--before` with a later date, or `--min-release-age=0` to npm: each one turns the rule off.

## Session image

To check the [container sandbox](../SPEC.md#24-the-container-sandbox) in a real container, with a throwaway provider volume:

```sh
NIGHTDOKK_SMOKE_IMAGE=localhost/nightdokk-session:dev uv --directory backend run pytest tests/test_podman_smoke.py
```

`npm run image:build` builds [`containers/Containerfile`](../containers/Containerfile), the image agents run in, and labels it `nightdokk.image_source` with a hash of the files in `containers/` and its subfolders, so [`npm run doctor`](#doctor) can tell an image built from older files. After a build, also the one an [update](../SPEC.md#29-updating-nightdokk) runs, it removes earlier session images: those with that label that lost their name and that no container uses. What it pins, and where a new value comes from:

| What                                               | Pinned as                                                          | Release and checksums                                                                                      |
| -------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Debian base image                                  | a dated `bookworm-YYYYMMDD-slim` tag and its multi-platform digest | [Docker Hub](https://hub.docker.com/_/debian/tags)                                                         |
| Node.js                                            | `NODE_VERSION`, `NODE_SHA256_*`                                    | `SHASUMS256.txt` of the release on [nodejs.org](https://nodejs.org/dist/)                                  |
| `claude`, `codex`                                  | `CLAUDE_CODE_VERSION`, `CODEX_VERSION`                             | `npm view <package> time`                                                                                  |
| `agy`                                              | `AGY_VERSION`, `AGY_SHA256_*`                                      | the asset digests of its [GitHub releases](https://github.com/google-antigravity/antigravity-cli/releases) |
| RTK, the `rtk-oss` archive: the Apache-2.0 edition | `RTK_VERSION`, `RTK_SHA256_*`                                      | `checksums.txt` of its [GitHub releases](https://github.com/rtk-ai/rtk/releases)                           |

To change one, open a pull request that picks a release at least 7 days old and copies its checksums for both `amd64` and `arm64`. No check reads release dates, so the reviewer does.

Every file the image downloads goes through [`containers/fetch-verified.sh`](../containers/fetch-verified.sh), which fetches over HTTPS only, so a wrong checksum fails the build. `npm run check:containerfile`, part of `check:repo`, tests that and rejects a `Containerfile` with a base image without a digest, a version that is not exact, a download that skips the checksum, or an installer it cannot read. It builds no image.

`claude` and `agy` cannot update themselves in a running container: `DISABLE_AUTOUPDATER` and `AGY_CLI_DISABLE_AUTO_UPDATE` are set, and the binaries belong to root. Debian packages still [float](./known-issues.md).

## Security checks

`npm run check:security` runs in `npm run check` and in the `Repository checks` job. Each of these blocks a pull request, except most [known vulnerabilities](#known-vulnerabilities):

| What                                                                                     | Tool                                                                                                                                                                                                                                 | Where                                                                                               |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Python: SQL built from strings, shell calls, `eval`, `pickle` and other unsafe functions | Ruff's bandit rules (`S`)                                                                                                                                                                                                            | `check:backend`, the commit hook                                                                    |
| TypeScript: SQL in a template literal, `child_process`, `eval`                           | [eslint-plugin-security](https://github.com/eslint-community/eslint-plugin-security), [eslint-plugin-sql](https://github.com/gajus/eslint-plugin-sql)'s `no-unsafe-query`, and sonarjs's `sql-queries`, `os-command` and `code-eval` | `check:frontend`, `check:server`, the commit hook                                                   |
| Known vulnerabilities in every tracked `package-lock.json`                               | `npm audit`                                                                                                                                                                                                                          | `check:security`                                                                                    |
| Known vulnerabilities in `backend/uv.lock`                                               | [pip-audit](https://github.com/pypa/pip-audit), a backend dev dependency, on `uv export` with every hash                                                                                                                             | `check:security`                                                                                    |
| Secrets                                                                                  | [gitleaks](https://github.com/gitleaks/gitleaks) (MIT)                                                                                                                                                                               | the staged changes before each commit; the uncommitted changes and every commit in `check:security` |

### Known vulnerabilities

A vulnerability blocks a pull request only when it is critical and the pull request changes the lock file that has it. In a lock file that the pull request does not change, a critical one is a warning, and so is an audit that could not run. Less serious ones are not listed: run `npm audit` in the folder to see them. New advisories come out every day, often before the fixed version is 7 days old, so they must not stop work on something else.

`pip-audit` gives no severity, so [`scripts/security/audit.mjs`](../scripts/security/audit.mjs) reads GitHub's severity from [OSV](https://osv.dev), and sends only the number of the advisory. A vulnerability that GitHub has not rated is a warning.

### Tests of the checks

[`scripts/security/security.test.mjs`](../scripts/security/security.test.mjs) plants a SQL string, a shell call, `eval`, a vulnerable locked package for npm and for uv, and a fake token in a repository, and fails unless each check finds it; it also fails unless a gitleaks download with a wrong checksum is refused.

gitleaks is a pinned release, run directly and not through `gitleaks-action`. [`scripts/security/gitleaks.mjs`](../scripts/security/gitleaks.mjs) downloads it once into `.tools/`, from GitHub's release page, and refuses it unless its SHA-256 is the one written in the script. The 7-day rule of [dependencies](#dependencies) holds for it too: to update it, pick a release at least 7 days old and copy its checksums from the release's `checksums.txt`. TruffleHog and ggshield are not used because they send what they scan outside.

Ruff's `S603` is off: it flags every `subprocess` call without a shell, which is the safe form, and `S602`, `S604`, `S605` and `S607` stay on. In the frontend, `security/detect-object-injection` flags every `object[key]`, and `security/detect-unsafe-regex` guesses wrong about linear patterns; both are off. Any other finding that is not real gets a suppression on its own line with the reason.

## Code limits

The checks keep functions and files small enough to read. When one fails, split the code into well-named functions, components, or files.

| Limit                                  | Frontend (ESLint)                                       | Backend                        |
| -------------------------------------- | ------------------------------------------------------- | ------------------------------ |
| Cognitive complexity 15                | `sonarjs/cognitive-complexity`                          | `complexipy`                   |
| Cyclomatic complexity 10               | `complexity`                                            | Ruff `C901`                    |
| Nesting 4                              | `max-depth`                                             | Ruff `PLR1702`                 |
| Parameters 4; pass more as one object  | `max-params`                                            | Ruff `PLR0913`                 |
| Function size                          | 100 lines, tests not counted (`max-lines-per-function`) | 50 statements (Ruff `PLR0915`) |
| File size 500 lines, tests not counted | `scripts/features.mjs`                                  | `scripts/features.mjs`         |

The numbers follow common standards: 15 is Sonar's limit for cognitive complexity, and 10 is McCabe's for cyclomatic complexity (NIST SP 500-235). The server has the limits of the frontend. They are in `frontend/eslint.config.js`, `server/eslint.config.js`, `backend/pyproject.toml`, `package.json` (`complexipy`), and `scripts/features.mjs`.

## Unused Python code

[vulture](https://github.com/jendrikseipp/vulture) scans `backend/src`, without the tests, so code that only a test uses fails too. Its minimum confidence is 60, the value it gives every unused function, class, method, attribute and variable: a higher one would report none of them. What it cannot see, such as routes, validators, and Pydantic fields that are only serialized, is listed under `[tool.vulture]` in `backend/pyproject.toml`. A name there is ignored everywhere in `backend/src`, so add one only when the code is used.

## Comments

Code carries no comments or docstrings: say it with names, types or a test, and record a known problem in [known issues](./known-issues.md).

| Code                        | Check                                                                                             | What stays                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| TypeScript, JavaScript      | ESLint rule [`frontend/eslint-no-comments.js`](../frontend/eslint-no-comments.js), JSDoc included | `eslint-disable*`, `@ts-expect-error`, `/// <reference>`, `/** @galleryOnly */`, shebangs |
| Python, docstrings included | [`repo_checks/comments.py`](../backend/src/repo_checks/comments.py)                               | `# type: ignore`, `# noqa`, `# pyright: ignore`, shebangs                                 |
| CSS                         | `scripts/check-files.mjs`                                                                         | –                                                                                         |

YAML, TOML, `Containerfile`, `.npmrc`, ignore files, JSON, LikeC4 and SQL files may have comments; no check reads them.

## Duplicate code

`npm run check:duplicates` fails when the same code is written twice in `frontend/src`, `server/src` or `backend/src`, tests and the mock data in `frontend/src/mocks/` left out. It needs no model and gives the same answer every time:

- It copies the code to a temporary folder and prepares the copies, every line kept in its place: imports, re-exports, interfaces and type aliases, Python methods whose body is only `...`, and `__init__` methods that only store their arguments become empty lines, because every file repeats them in its own words. A Python string over several lines becomes one string with its hash, because jscpd reads the inside of triple quotes as code. A unique string after each top-level statement, def, and class stops a match from running from one function into the next.
- [jscpd](https://github.com/kucherenko/jscpd) compares the tokens with names ignored and literals kept: at least 50 tokens on 5 lines, with up to 3 changed lines inside a match. A list that matches itself a line further on is dropped.
- It prints both places of every match with their lines. Move the shared code into one function, hook, or component. Only when both copies must stay, add the pair of files to [`scripts/duplicates/allowed.txt`](../scripts/duplicates/allowed.txt) with the reason, which the review of the pull request accepts or not. A pair there that no longer shares code fails too.
- A `jscpd:ignore` comment in the code fails the check, because it would hide the lines from it.

## Test hygiene

`npm run check:test-hygiene` reads the syntax tree of the backend tests and of the frontend, Playwright and script tests, so a test that only mentions a word in a string passes. It fails on:

| Rule    | Backend                                                                                                                                             | Frontend, Playwright and scripts                                                                                                                                                                                                                                                                                                           |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sleep` | `time.sleep`, and `asyncio.sleep` with anything but `0`                                                                                             | `setTimeout`, `setInterval` or `sleep` with a delay other than `0`, `page.waitForTimeout`, and the polls `toPass`, `expect.poll`, `vi.waitFor`, `vi.waitUntil`, and Testing Library's `waitFor` and `waitForElementToBeRemoved`                                                                                                            |
| `retry` | a `flaky` or `rerun` mark, `flaky` or `pytest-rerunfailures`, and a loop that catches a failed `assert`                                             | a `retry` or `retries` option or setting, and a loop that catches a failed `expect` or `assert`                                                                                                                                                                                                                                            |
| `skip`  | `skip`, `skipif`, `importorskip`, `pytest.skip` or `unittest.SkipTest` without a reason; `xfail` without a reason and `strict=True`; `pytest.xfail` | `skip`, `fixme`, `todo`, `fail`, `fails`, `xit`, `skipIf` and `runIf`. Only a form that takes a reason passes, with the reason written: `test.skip(condition, 'why')` and `test.fail(condition, 'why')` in Playwright, `context.skip('why')`, and `{ skip: 'why' }` in `node:test`. Vitest's `it.skip`, `it.todo` and `it.fails` take none |
| `only`  |                                                                                                                                                     | `.only`, `{ only: true }`, and `allowOnly`                                                                                                                                                                                                                                                                                                 |

A bounded poll counts as a sleep in both languages: a loop around `sleep` in Python, and `toPass`, `expect.poll` or `waitFor` in TypeScript. A `setTimeout` or `setInterval` after `vi.useFakeTimers()` in the same block, or with it in a `beforeEach`, is no sleep; `toFake` and `shouldAdvanceTime` leave some time real, so they do not count. Testing Library's `findBy` queries and Playwright's waiting assertions, such as `toBeVisible`, are allowed.

The flags `--retry`, `--retries`, `--reruns` and `--allowOnly` are rejected in the `package.json` scripts, the GitHub workflows, `lefthook.yml`, and pytest's settings (`pyproject.toml`, `pytest.ini`, `tox.ini`, `setup.cfg`); `curl --retry` retries a download, not a test. Vitest already refuses `.only` in CI, and Playwright does with `forbidOnly`.

Today's violations are in [`scripts/test-hygiene/allowed.txt`](../scripts/test-hygiene/allowed.txt), one line each: `file | function or test | rule | reason`. The list only shrinks: a line that nothing needs any more fails the check, and the review of a pull request accepts no new one. The check follows names, not behavior, so a wait hidden in a helper of another package is not seen.

The [trials](#trials-with-real-podman) in `server/src/test/trial` are programs that people start, not tests, so their waiting is allowed. A `*.test.ts` file there is checked like any other.

## The move to TypeScript

The backend moves from Python to `server/`. `npm run moved` reads the Python code each time and finds its functions, methods, classes, constants of files and classes, tests, routes, background jobs, `NIGHTDOKK_*` settings and the database: tables, columns, `CHECK`, `UNIQUE`, primary keys, indexes and the rows that a new database starts with. Each of them is open until a file in `server/moved/` says where it went. The script, the folder and this section are deleted together with the Python server.

| Command                                 | Shows                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run moved`                         | How much is open for each stream of the plan. `nobody` holds files that the plan gives to no stream |
| `npm run moved -- E`                    | The files of stream E and how much is open in each                                                  |
| `npm run moved -- app/session_turns.py` | The first line to write for this file, and the names that are open                                  |

Each pull request adds its own file, such as `server/moved/E1.txt`, with one line for each Python file:

```
backend/src/nightdokk/app/session_turns.py | 3f9c0a7d21be | moved to server/src/app/turns.ts, server/src/app/lock.ts
  SessionTurns._release | moved to server/src/app/lock.ts Lock.free
  Outlasts | replaced by a type in server/src/app/turns.ts
  NOTHING | left out, because no code reads it
backend/src/nightdokk/core/models.py | 0a1b2c3d4e5f | parts moved to server/src/core/session.ts
  Session
  SessionFailedReason
backend/src/nightdokk/adapters/git.py | stays
```

- **Same name.** A name needs no line of its own when a named file has it in TypeScript spelling: `turn_if_free` is `turnIfFree`, `_MAX_WAIT` is `MAX_WAIT` or `maxWait`. A method is looked for in the class, type or function with the name of its class. It may also be a function of the file if no other class in the Python file has a method of that name.
- **Tests.** A test counts when a test with the same words exists: `test_it_ends` is `it('it ends')`. A skipped test does not count.
- **Routes.** Write the whole path where the route is declared, such as `/api/runs/{run_id}`.
- **Jobs.** Each background job needs its own indented line, such as `job recover`, because names like `node` appear in many places.
- **Exceptions.** Each has an indented line. "Left out" for a class covers its methods, "replaced by" and "moved to" do not. The whole Python file can be left out too, with a reason.
- **Parts.** "Parts moved to" counts only the names below it. The others stay open for another pull request.
- **Hash.** It belongs to the Python file that was carried over. When that file changes, the check fails until the change is carried over and the hash is renewed.

An `__init__`, a field and a member of an enum have no entry, because they go with their class. The script only finds what has no partner. Whether the partner does the same is the question of the skill [`completeness-review`](../.claude/skills/completeness-review/SKILL.md). `npm run check:moved -- --all` also fails while anything is open.

The parsers of agent output are checked against recordings in `scripts/parser-recordings/`: what the Python parser makes of each line of the fixtures and of the lines written by hand in `*.lines.json`. The test `recordings.test.ts` feeds the same lines to the TypeScript parser. After a change to a Python parser or to its lines, write the results again with `npm run recordings`. CI fails when they are out of date. The folder is deleted together with the Python parsers.

### Stories for both servers

A story in `server/stories/` is a list of steps: calls of the API, what the pretend agents and Podman do, and time that passes. Both servers play it, and the answers of the API and the requests to Podman and Git must be the same. Python writes them to `results/`. `backend/tests/test_stories.py` fails when Python does something else than recorded, and `server/src/test/stories/stories.test.ts` compares the new server with the same files.

| Step                                                                                                                         | What happens                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ "call": "POST /api/runs", "body": {}, "save_as": "run" }`                                                                 | A call of the API. Later steps use the saved answer, such as `{run.id}` or `{run.session_ids.0}`                                                                                                                                    |
| `{ "call": "POST /api/…/reply", "form": {}, "files": [{ "name": "a.txt", "type": "text/plain", "content": "" }] }`           | A call that sends a form with files                                                                                                                                                                                                 |
| `{ "at_once": [call, call] }`                                                                                                | Calls that overlap. Their answers are sorted by status, because either may win                                                                                                                                                      |
| `{ "container": 1, "commits": "Subject", "says": ["id", "done"], "exits": 0 }`                                               | The first container that was created commits, prints lines and ends. Checks are containers too. What a line means is in `FakeProvider`. `"answers": ["Done"]` writes its answers to the review comments, in the order of its prompt |
| `{ "pass_seconds": 60 }`                                                                                                     | Time passes in rounds of 10 seconds. In each, every background job runs once                                                                                                                                                        |
| `{ "hold": "start" }`, `{ "let_go": "start" }`                                                                               | Requests of this kind are sent, but do nothing until they are let go. A restart in between is refused                                                                                                                               |
| `{ "next": "start", "gets": "no answer" }`                                                                                   | The next request does its work, but its answer is lost. With `"refused"` it does nothing                                                                                                                                            |
| `{ "next": "push", "gets": "unreachable" }`                                                                                  | The same for a request to GitHub, which can also get `"signed out"`. `hold` works for these too                                                                                                                                     |
| `{ "origin": "GitHub" }`, `{ "origin": "elsewhere" }`                                                                        | The project is on GitHub or not. At the beginning it is not. The first `GitHub` also gives the owner a commit that is not on GitHub                                                                                                 |
| `{ "main_moves_on": "Subject" }`                                                                                             | `main` on GitHub gets a commit                                                                                                                                                                                                      |
| `{ "pull_request": 7, "checks": { "tests": "failed" }, "logs": { "tests": "…" }, "has_conflict": true }`                     | What GitHub says about the newest commit of the first pull request. The next one is 8. A push takes its checks away                                                                                                                 |
| `{ "pull_request": 7, "comment": { "says": "Why?", "thread": "T1" }, "threads": { "T1": "resolved" }, "becomes": "closed" }` | What people do there. A comment can be `"by": "stranger"` or `"is_draft": true`                                                                                                                                                     |
| `{ "podman": "gone" }`, `{ "podman": "back" }`                                                                               | Podman does not answer                                                                                                                                                                                                              |
| `{ "restart": true }`                                                                                                        | The server is killed and starts again. The containers keep running                                                                                                                                                                  |

GitHub is `story_github.py` in Python, with a real repository in the folder of the story, and `pretendGitHub.ts` with `pretendGit.ts` in TypeScript. Requests that only look at GitHub are not in the results. `newest_base` in the results is the file with the newest `main` that the agent gets, with the name and the subject of the commit in it. Whether a pull request has a conflict is unknown until its checks are reported or the story says it. In a round Python runs the jobs one after another: the main loop, then the copies of projects, the pull requests, their checks, merges and comments. Some times in the results depend on this order.

After each step, both wait until nothing more can happen without the next one. No step sleeps. Ids and commits are replaced by their order of appearance, such as `<id 1>`, and times by the seconds since the story began, such as `<time +70s>`. The fields of an answer are sorted by name.

- **Add a story:** write the file, run `npm run stories`, and read its result line by line: it is what the new server will have to do. Put a mistake into Python and see the story fail. If Python gives a random order, change the story: two runs need time between them, for example.
- **Take one off the waiting list:** `waiting.txt` names the stories that the new server cannot play yet, with the pieces of the plan that each needs. Delete the line, and the test plays the story on the server of `newServer.ts`. That is the whole server of `joinServer`, with a pretend executor and a pretend clock. Other tests can start it too, as `server/src/start/server.test.ts` does. A test fails when all pieces of a waiting story are finished. Only the review sees that a story came back, so never put one back.
- **Differ on purpose:** a story with `differs` and a reason has a second result in `new-server/`, written by hand. The reason also has to be in `server/moved/wanted.md`.

The Python part is deleted together with the Python server. The stories and their results stay.

## Test speed

Vitest runs many frontend test files in one worker, and those files share the loaded modules and the page. Loading them once per worker instead of once per file is what makes the tests fast.

- A file that calls `vi.mock` or `vi.doMock` is named `*.mocked.test.tsx` and gets its own modules and page. ESLint rejects these calls in any other test file.
- Each file undoes what it changes. After a component test file, [`setup.ts`](../frontend/src/test/setup.ts) resets the timers, stubbed globals, browser storage and URL, empties `<body>`, and removes the attributes of `<html>`. It does not reset a value that a module of the app keeps, and it does not run for `*.test.ts` files.
- When a test fails only together with other files, run `npx vitest run --isolate` in `frontend/`. If the test passes there, another file left state behind.
- A test that passes with other files but fails alone relies on state another file left. Make it set up that state itself.

## Versions

The version is `0.1.0` in `backend/pyproject.toml` and `backend/src/nightdokk/__init__.py`. Nothing raises it automatically and there is no changelog: the history of `main` holds one commit per pull request, with its title and description. Change the version by hand, in both files, and run `uv lock` in `backend/`, when a release is worth naming.

## Names of branches, commits and pull requests

All of them follow [Conventional Commits](https://www.conventionalcommits.org/), with one list of types, `TYPES` in [`scripts/pr-title.mjs`](../scripts/pr-title.mjs): `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, `revert`.

| What                       | Form                                                                                                                                  | Checked by                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch                     | `type/short-summary`, such as `ci/faster-checks`: lowercase letters, digits and hyphens, because Git allows no colon in a branch name | [`scripts/hooks/branch-name.mjs`](../scripts/hooks/branch-name.mjs), before a push; the ruleset `Branch names` on GitHub, which reads only the type |
| Commit message, first line | `type(scope): summary`, as for a title                                                                                                | [`scripts/hooks/commit-message.mjs`](../scripts/hooks/commit-message.mjs), in the `commit-msg` hook                                                 |
| Pull request title         | `type(scope): summary`, such as `feat(boards): add item keys`, at most 100 characters                                                 | [`scripts/pr-title.mjs`](../scripts/pr-title.mjs), in CI                                                                                            |
| Pull request description   | a short paragraph on why, then at most 8 bullets                                                                                      | [`scripts/pr-description.mjs`](../scripts/pr-description.mjs), in CI                                                                                |

The type is the main purpose of the change. The scope is optional, usually the feature folder, and `!` marks a breaking change. Leave ticket keys out: a ticket is linked to the run.

A tool may name a branch its own way, such as `claude/…` from the Claude app or `nightdokk/<id>` from Nightdokk itself. Rename it before the first push: `git branch -m ci/faster-checks`. The push check reads the names the branches get on the remote, and lets `main` and deleted branches through. The messages Git writes itself pass too: merges, reverts, and `fixup!`, `squash!` and `amend!` commits.

Pull requests are squashed, so the title becomes the commit on `main`. CI's `Repository checks` job checks the title and the description on every push; [`.github/workflows/pr-title.yml`](../.github/workflows/pr-title.yml) checks the title and the description again when you edit them, which starts no CI run.

The squash commit takes the pull request's description as its body, so it has one shape: a short paragraph on why, then at most 8 bullets on what changed and on the limits, including any decision a reviewer would not guess. The check rejects headings, a second paragraph, a description that starts with a bullet, more than 8 bullets, nested ones included, and more than 1,200 characters. It does not judge how short the paragraph is; aim for 1–3 sentences. It ignores `Co-Authored-By:` and "Generated with Claude Code" lines, which a description leaves out: GitHub adds the first from the branch's commits. [`scripts/pr-attribution.mjs`](../scripts/pr-attribution.mjs) removes both from the description on GitHub, and edits it only when it has one. It runs in two places:

- In Claude Code, a `PostToolUse` hook in [`.claude/settings.json`](../.claude/settings.json) runs it after `gh pr create` or `gh pr edit`, so it sees what GitHub stored, however the command passed the description. A failure of the hook does not fail the command.
- [`.github/workflows/pr-title.yml`](../.github/workflows/pr-title.yml) runs it for pull requests made any other way, such as in the desktop app or on the web. Opening or reopening starts the job only when the description has such a line. Its own edit starts no run, as no event made with `GITHUB_TOKEN` does. The workflow runs the base branch's scripts, not the pull request's, as its job has a write token; a pull request can still change the workflow file itself.

Review notes, checks and screenshots go in a comment.

## CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on pull requests, not again on `main`. The ruleset does not require a branch to be up to date before it merges, which saves a second run; two pull requests merged one after the other are each checked against the older `main`, so merge one that touches the other's code only after updating it. Actions minutes are free in a public repository, so the slow work is split into jobs that run at the same time, and a pull request waits only for the longest one:

- A draft pull request runs nothing until it is marked ready for review.
- A new push cancels the run of the previous one.
- `Changed files` decides which of the backend, frontend and server jobs the changed files need, and makes sure `main` has the frontend caches. Those jobs wait only for it, and then run at the same time.
- `Repository checks` runs beside them on every pull request: it checks the title and description, runs `npm run check:repo` and `npm run check:architecture`, and labels the pull request.
- `Backend Quality & Tests` runs only when `backend/`, `server/stories/`, a Python script in `scripts/` or `scripts/auth-status.mjs` changed. It also runs the [design models](#design-models) when they, the backend's dependencies, its settings or its Python version changed.
- `Frontend Quality`, `Build the prototype` and the four parts of the layout tests run only when `frontend/`, `.prettierrc` or `scripts/ports.mjs` changed. The first runs `npm run check:frontend`. The second builds the prototype once, and each part downloads that build and runs its share of the Playwright layout suite, so one push reports failures of the checks and of every part. Playwright splits by the number of tests, not by their time, so the tests of `prototype-states.spec.ts` (project `page-states`, 1 part) run apart from the others (project `behavior`, 3 parts). `Layout tests` then passes only if no part failed and `Changed files` passed; the ruleset requires it, not the parts, so their number can change. They need no backend; full-stack browser tests come back with the first feature moved from the prototype. To run one part locally: `npm --prefix frontend run test:layout -- --project=behavior --shard=1/3`.
- `Server Quality & Tests` runs only when `server/`, the Python executor, `backend/src/nightdokk/core/`, the example messages, `scripts/parser-recordings/`, the backend's dependencies, settings or Python version, `.prettierrc` or `frontend/eslint-no-comments.js` changed, with Node.js 24 and the Python executor that the tests start. It runs `npm run check:server` and `npm run test:server`.
- `Repository checks` also runs `npm run check:architecture`, `npm run check:duplicates`, `npm run check:format`, `npm run check:hook`, `npm run check:property-tests`, `npm run check:executor-messages`, `npm run check:server-api`, `npm run check:recordings` and `npm run check:moved`. It installs `server/` and `docs/architecture` with npm's download cache and unpacks the frontend jobs' `node_modules`, whose TypeScript compiler the check uses, so every pull request is checked against the import rules and for copied code, also one whose commits skipped the hooks. Last, it runs `npm run check:security`, with the whole history checked out for gitleaks.
- The frontend jobs unpack `frontend/node_modules` (about 50 MB packed), and the layout jobs also the Playwright browsers, from the Actions cache, keyed by the hash of `frontend/package-lock.json`, and install only what no cache holds. A pull request can read the caches of `main`, not of other pull requests, so [`.github/workflows/cache-frontend-dependencies.yml`](../.github/workflows/cache-frontend-dependencies.yml) makes them on `main`. Nobody starts it by hand, on a schedule, or after a merge: when a pull request keeps `main`'s lock file and `main` has no cache for it, such as after a lock change or 7 days unused, `Changed files` starts it, or waits for the run already going, and the frontend jobs then unpack. A pull request that changes the lock file saves its own caches once, for its later pushes.
- Each run of that workflow deletes the caches of closed and merged pull requests and of other branches, and keeps the 4 newest versions of each frontend cache on `main`. GitHub itself deletes a cache unused for 7 days, and the oldest ones when the repository passes 10 GB.
- A change to `ci.yml` or the root `package.json` runs every job. A skipped job counts as passed for the required checks.
- Push a pull request once it is ready, and push review fixes together: every push runs CI again. Keep it a draft while it is still changing. When two pull requests are ready, merge them one right after the other.

## Pull request labels

The `Repository checks` job in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) labels a pull request when it is opened, updated, reopened, or marked ready. It reads [`projects-configs/nightdokk.yml`](../projects-configs/nightdokk.yml), lists the pull request's changed files, and sets its `area/`, `feature/`, `lang/`, and `size/` labels as described in the [projects guide](./projects.md#labels). A pull request from a fork gets a read-only token, so it is not labelled.

To see the labels a pull request would get without changing it, run the same command with `--dry-run` (here for pull request 22; `gh` must be signed in):

```sh
cd backend && uv run --frozen python -m repo_checks.github_labels olena-palii/Nightdokk 22 ../projects-configs/nightdokk.yml --dry-run
```

## Architecture diagrams

The architecture is described in [LikeC4](https://likec4.dev) files in [`docs/architecture/`](./architecture/): `model.c4` holds the parts and their relationships, `views.c4` the diagrams. They show the code as it is today, not the plans in the [roadmap](./roadmap.md). Install the viewer once, then start it; it reloads as you edit:

```sh
npm --prefix docs/architecture ci
npm run architecture
```

Open the address it prints, usually <http://localhost:5173>. The model also holds which part may import which: each part names its folders, and its `imports` arrows are the only imports allowed. `npm run check:architecture` checks the code against them, and the commit hook draws them as tables. [`docs/architecture/README.md`](./architecture/README.md) shows the tables and how to change a rule.
