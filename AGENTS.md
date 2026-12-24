# Nightdokk rules

Only the rules no check can decide. The commit hooks and CI enforce the rest, and each failure says what to fix. [SPEC.md](./SPEC.md) says how the system works, [docs/README.md](./docs/README.md) where everything else is.

## Before you finish

- Checks run in the hooks and in CI, nowhere else. Never run the whole suite on your own; run a single test or check only when you need its answer for the change at hand.
- Fix what a check reports. Never use `--no-verify`, raise a limit, add a suppression or an allow-list line, or loosen a test.
- If the same check fails twice, stop and report the exact error.
- Name a branch `type/short-summary` before its first push, and commits and pull requests `type(scope): summary`. A description is one short paragraph on why, then at most 8 bullets ([details](./docs/development.md#names-of-branches-commits-and-pull-requests)).
- In the same change, update `SPEC.md` and `docs/architecture/` when behavior or structure changes, `docs/roadmap.md` when a feature is built, and `docs/known-issues.md` when a problem is fixed or left open.
- Rewrite code across many files with a syntax-tree tool (ts-morph, libcst), never with find-and-replace.

## Code

- Build only what is needed now. For anything outside the supported contract, raise a clear error: no fallbacks, shims, or parsing of shapes nobody has seen.
- When an interface changes, update every caller and delete the old one in the same change.
- Give each concept one name and one type, and run each outside program through its one adapter and configured path.
- Make invalid states impossible: tagged unions instead of optional fields, and one record for fields that are set together.
- Never make a dependency optional only for the tests.
- Parse outside input once, where it enters, into strict types. No casts after that.

## Backend

- Put a new feature in `backend/src/nightdokk/features/<name>/`, with the same files as the others and the same name as in the frontend.
- Change a session's state only through `transition()` in `core/state_machine.py`; `validated_copy(state=…)` does not check it.
- Session state lives only in SQLite, never in a second copy in memory. Use UUIDs for ids that outlive a restart.
- A container never gets the database, the host's `.git`, SSH keys, or push tokens.
- Raw agent output goes to `stream.jsonl`, never to the `events` table. Back up only with SQLite's online backup.
- Read feature flags from the injected `FeatureFlags`, never from the environment.
- Take 5h/7d limits only from the provider; without them say "unavailable", never an estimate.

## Frontend

- Start a new UI feature in the [prototype](./frontend/src/prototype/README.md), in its own folder and without a feature flag.
- Look in `frontend/src/ui/` before writing a component, and use theme tokens (`bg-surface`), never palette colors (`bg-slate-950`).
- Keep tabs and navigation outside scroll containers, use no negative margins inside them, and keep `Table` `relative`.
- Keep the entity, version, filter, and return page in the URL, and a preview version apart from `main`.
- When the app stops using a variant of a component, delete it from the component and the gallery.

## Tests

- Use real SQLite files and real Git repositories. Fake only `podman`, `claude`, `codex`, and clocks.
- Test what a user or caller sees, never internal state or private helpers.
- Test at the cheapest level: a rule for all code in a static check, logic in `domain/`, a `ui/` component once in `ui/`, layout in Playwright, looks by eye in the gallery.
- One test covers one behavior, and its name says what broke. Do not repeat a table from the code.

## Models

- Use the cheapest model that can do the task; the strongest is for design, concurrency bugs, spec changes, and the final review.
