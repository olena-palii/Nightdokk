# Nightdokk — Shared Engineering Standards (`AGENTS.md`)

> Canonical rules for all AI agents (Antigravity, Claude Code, Codex) and human contributors working on **Nightdokk**. Read [`SPEC.md`](./SPEC.md) for product and architectural context, and [`docs/README.md`](./docs/README.md) for where everything else is documented.

---

## 1. Core Engineering Principles

### YAGNI & Fail-Fast
- **Build only for the actual contract:** Avoid speculative generality, legacy shims, silent recovery paths, or premature optimization. When inputs, versions, or configs fall outside the supported contract, raise a clear error instead of adding fallback code.
- **No speculative defensive parsing:** Parse CLI/API outputs (`claude`, `codex`, `podman`, HTTP) strictly against observed schemas. Do not invent fallback branches for hypothetical shapes.
- **No backward-compatibility shims:** When refactoring internal interfaces, update all callers and tests to the new canonical interface and delete the old one immediately. Dead code misleads future agent runs.
- **Single canonical representation:** Never define synonym enums, duplicate status strings, or parallel DTOs for the same concept across backend and frontend.
- **Single canonical execution path:** Invoke `podman`, `git`, `claude`, and `codex` through one explicit configured path/adapter. Fail fast if unavailable; do not build multi-tier binary discovery ladders.

### Make Invalid States Unrepresentable (Parse, Don't Validate)
- **Exact, narrow types:** Use discriminated unions (`Literal` tagged unions in Python/TypeScript) and per-endpoint schemas instead of flat all-optional property bags.
- **Non-optional required dependencies:** Never make a constructor parameter `T | None = None` just for test convenience when production always supplies it.
- **Group correlated optionals:** When fields are always present or absent together (e.g., `paused_limit` + `resume_at`, or `remote_agent` + `endpoint`), model them as a single typed record or discriminated variant.
- **Parse once at I/O boundaries:** Validate external inputs (HTTP requests, YAML orchestrators, CLI JSON streams, env/config files) into strict domain types at the boundary. Never scatter unchecked casts (`cast`, `as any`, `# type: ignore`) through core logic.
- **Single source of truth for state:** SQLite WAL is the canonical state store for Control Plane state; Podman labels (`nightdokk.session_id`) are reconciled against it on startup. Never mirror mutable session state in parallel in-memory dicts that can drift. Use UUIDs, never in-memory monotonic counters, for cross-restart IDs.

---

## 2. Nightdokk Architectural Invariants

1. **Strict inward layer boundaries** (the rules live in [`docs/architecture/model.c4`](./docs/architecture/model.c4), drawn as a table in [`docs/architecture/README.md`](./docs/architecture/README.md); `npm run check:architecture` enforces them, the outside libraries `fastapi`, `sqlite3`, and `subprocess` included):
   - `nightdokk.core` imports **nothing** from `app`, `adapters`, `api`, `fastapi`, `sqlite3`, or `subprocess`.
   - `nightdokk.app` imports **only** `nightdokk.core` (and stdlib/typing).
   - `nightdokk.adapters` imports **only** `nightdokk.core` (implements `core.ports`).
   - `nightdokk.api` imports `nightdokk.app` and `nightdokk.core` — **never** `nightdokk.adapters`, and from `core/ports.py` only errors: an endpoint only calls a service in `app/`, whose repositories are private (`npm run check:architecture` checks the imported module, and names ending in `Port`, `Repository` or `Repositories`).
   - `nightdokk.bootstrap` is the sole composition root wiring adapters into services and FastAPI.
   - The engine (`core`, `app`, `adapters`, `api`) imports nothing from `nightdokk.features`.
2. **One backend feature, one folder:** put every new backend feature in `backend/src/nightdokk/features/<name>/`, named like its folder in `frontend/src/features/` with `_` for `-`. Inside, the same layers: `models.py` and `ports.py` (domain, like `core`), `service.py` (like `app`, may use `nightdokk.app`), `sqlite.py` (storage, like `adapters`, may use `nightdokk.adapters.sqlite` and `sqlite3`), `api.py` (a FastAPI router, may use `nightdokk.api.errors`), and `feature.py` with one `install(app, …)` function that `bootstrap.py` calls (may use `nightdokk.adapters.sqlite`). A feature with no HTTP API, such as a command, has one function that runs it instead, such as `run(…)`. Features never depend on each other in circles. `npm run check:architecture` enforces the layers, `import-linter` the circles, and `npm run check:features` the folder rules and the 400-line limit. Sessions, containers, providers, git, limits, workflows, projects and nodes stay in the layer packages: they are the engine every feature uses.
3. **Migrations:** a new one goes in the `migrations/` folder of its feature, or in `adapters/sqlite/migrations/` for the engine, named `YYYYMMDDHHMM_<name>.sql` (UTC time of writing). All folders run in one order by name; `001`…`006` are frozen.
4. **State machine discipline:** All session state transitions MUST pass through `nightdokk.core.state_machine.transition()`. Never mutate `session.state` directly.
5. **Container security boundary:** Containers NEVER mount the SQLite database, host `.git` directory, SSH keys, or GitHub push tokens. Each session gets its own `git clone --local` and `/artifacts/<session_id>`.
6. **SQLite hygiene:**
   - Raw agent `stdout`/`stderr` goes to `/artifacts/<session_id>/stream.jsonl`, NEVER into the SQLite `events` table.
   - Backups MUST use SQLite Online Backup API (`backup()` / `VACUUM INTO`).
7. **Feature flags:** Read feature flags exclusively via `nightdokk.core.flags.FeatureFlags` injected from bootstrap — never scatter `os.getenv("NIGHTDOKK_FF_...")` in business logic.

### Frontend & UI Invariants
- **Scroll ownership:** Keep tabs and navigation outside scroll containers; never allow document-level overflow (`documentElement.scrollHeight === viewport.height`); avoid negative margins inside scroll containers; keep `Table` positioned (`relative`) so `sr-only` captions cannot escape.
- **Prototype first:** a new UI feature starts in the prototype and moves into the product as [`frontend/src/prototype/README.md`](./frontend/src/prototype/README.md) describes; never copy a component into a product version.
- **Reuse & semantic tokens:** Check `frontend/src/ui/` before creating primitives; import with `@/…` from outside the current folder and `./…` within it, never `../`; respect the import rules of [`docs/architecture/model.c4`](./docs/architecture/model.c4), which [`docs/architecture/README.md`](./docs/architecture/README.md) shows as tables (a new folder or rule goes in the model, never in ESLint); no circular imports, type-only ones included (`npm run cycles`); use semantic theme tokens (`bg-surface`, `--color-*`), never hardcoded palette colors (`bg-slate-950`).
- **The gallery shows what the app uses:** when the app stops using a component or a variant, such as a `size` or `variant` value, delete it from the component and from the gallery. `npm run knip` finds components that only the gallery uses, but it cannot see variants. Mark data made for the gallery with `@galleryOnly`.
- **Pull request titles and commits:** write both in Conventional Commits, `type(scope): summary` in the imperative, such as `feat(boards): add item keys`. The type is the main purpose of the change, one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `build`, `ci`, `chore`, or `revert`; the scope is optional, usually the feature folder; `!` marks a breaking change. Leave ticket keys out: a ticket is linked to the run. Pull requests are squashed, so the title becomes the commit on `main`; the `Repository checks` job rejects any other title.
- **Pull request descriptions:** a squash merge uses the title as the commit title and the description as the commit body, so write the description as that body, in one shape: a short paragraph on why the change is needed (1–3 sentences), then at most 8 bullets on what changed, including any decision a reviewer would not guess. No headings, at most 1,200 characters; the `Repository checks` job enforces this. Write it to a file and pass it with `--body-file`. Leave out `Co-Authored-By:` and "Generated with Claude Code" lines: put `Co-Authored-By:` in the commits, and GitHub adds it to the squash commit. Two layers remove the lines from a pull request that has them anyway: for Claude Code, the hook in `.claude/settings.json` ([`scripts/pr-description-hook.mjs`](./scripts/pr-description-hook.mjs)) after `gh pr create` or `gh pr edit`, and [`.github/workflows/pr-title.yml`](./.github/workflows/pr-title.yml) when a pull request is opened, reopened, or edited. Do not fix them by hand. Put review notes, checks, and questions in a comment, not in the description.
- **Repository-wide changes:** rename, move, or rewrite code across many files with a tool that edits the syntax tree, such as ts-morph for TypeScript or libcst for Python, never with find-and-replace or regular expressions, and run every check afterwards.
- **One feature, one folder:** put every new feature in its own folder in `frontend/src/features/`, even a small one, and do not add a feature flag for it. What two features share gets its own folder too. `npm run check:features` rejects loose files, folders that depend on each other in circles, and folders over 400 lines. Never raise a limit; split the folder.
- **Navigation contracts:** Preserve entity, version, filter, and return destination in URL routes/session history across browser refresh; keep preview version state separate from `main`.
- **Browser verification:** Run `npm run test:layout` in addition to `npm run check` for any UI or layout change.
- **Commit hooks:** a Lefthook hook runs the quick checks before each commit ([`lefthook.yml`](./lefthook.yml)). Fix what it reports; never skip it with `--no-verify`. It also stops a mention of a forbidden phrase from a private list outside the repository, in a commit or a pull request ([`docs/development.md`](./docs/development.md#forbidden-phrases)); never write such a phrase in the repository, in a test or in a message, and use an invented one such as "Acme Rocket" in examples. It does not replace `npm run check`.

---

## 3. Testing & Verification Standards

- **Test real boundaries, not mocks:** Test SQLite repositories against real temp SQLite WAL files and VCS adapters against real temp local git repos. Never mock `sqlite3` or `git` subprocess calls just to assert query/command strings. Reserve fakes only for external CLIs (`podman`, `claude`, `codex`) and clocks.
- **Test observable behavior, never implementation details:**
  - Frontend: query by accessible role/label/text and assert user-visible behavior or semantic attributes (e.g., `data-theme`). **Never** assert Tailwind CSS classes, internal React state, or full-DOM snapshots.
  - Backend: test public contracts and invariants, not private helpers (`_helper`).
- **Check each thing at the cheapest level that can catch it:**
  - A rule for all code (tokens, colors, shared components, imports) is a static check: a type, an ESLint rule, or a script in `npm run check`. Never write a test per component for it.
  - A calculation, filter, route, or format is a function in `domain/` with a test that renders nothing.
  - The state and keyboard behavior of a `ui/` primitive is tested once, in `ui/`. A feature that uses the primitive does not test it again.
  - Layout, scrolling, browser Back and reload are tested in Playwright. jsdom has no layout, so never fake sizes in a Vitest test.
  - How something looks (pixels, spacing, an exact color) is not tested; check it in the gallery. Contrast is checked once for every palette in `frontend/src/styles/theme.test.ts`.
- **Frontend test files:** a `.test.ts` file tests logic and runs in Node; a `.test.tsx` file renders and runs in jsdom. One test covers one behavior, and its name says what broke when it fails. Find elements by role and accessible name, never by `data-testid` or by their position in a list. Do not write a test that repeats a table from the code, such as one value per state; make the table a `Record` over every state so the compiler checks it. ESLint rejects `toHaveClass`, `toHaveStyle`, snapshots, test ids, and positional queries; `TESTS_TO_FIX` in [`frontend/eslint.config.js`](./frontend/eslint.config.js) lists the older files that still break a rule, and only shrinks.
- **No sleeps, polls, retries, or silent skips:** a test waits for an event or uses a fake clock or fake timers, is never focused with `.only`, is never run again until it passes, and is skipped only with a written reason. `npm run check:test-hygiene` rejects the rest; [`scripts/test-hygiene/allowed.txt`](./scripts/test-hygiene/allowed.txt) lists the older ones, and only shrinks.
- **API tests:** call the endpoints and check the response models and the SSE stream.
- **Full-stack browser tests:** there are none yet; they come back with the features moved from the prototype, a few high-value flows against the demo backend. The prototype's layout and navigation tests run in `npm run test:layout` and need no backend.
- **Not used on purpose:** formal proofs and mutation testing on every pull request. Strict types, `import-linter`, and `hypothesis` catch more for less; mutation testing runs only weekly and on demand, on `core/` and the domain code (`mutation-tests` in the roadmap).
- **Property-based tests for pure invariants:** Use `hypothesis` for state machine transitions, YAML orchestrator validation, and provider quota/TTL parsing.
- **Quota vs. token usage honesty:** Never fabricate 5h/7d `% remaining` from raw session token counts; source quota `%` directly from provider telemetry or report `unavailable`.
- **Only week-old releases:** packages are installed only in versions released at least 7 days ago (`exclude-newer` in `backend/pyproject.toml`, `min-release-age` in each `.npmrc`). Never turn the rule off for an install; if a fix needs a newer release, wait or ask. [`docs/development.md`](./docs/development.md#dependencies) has the details.
- **Code limits:** cognitive complexity 15, cyclomatic complexity 10, nesting 4, parameters 4, functions of 100 lines (Python: 50 statements), and files of 500 lines; tests are exempt from the size limits. [`docs/development.md`](./docs/development.md#code-limits) lists the checks. When one fails, split the code; never raise a limit.
- **Never weaken a gate to pass it:** no `# type: ignore`, `as any`, `eslint-disable`, or loosened test. If the same check fails twice, stop and report the exact error instead of looping.
- **Required verification before finishing any task:** run `npm run check` from the repo root. It is the single canonical path: CI runs the same scripts after a locked install (`uv sync --locked`, `npm ci`), and Python is pinned by `backend/.python-version`.
  - It runs `npm run check:repo`, `check:backend`, `check:frontend`, and `check:architecture`; [`docs/development.md`](./docs/development.md#available-npm-scripts-from-repo-root) says what each one runs.
  - Read [`docs/projects.md`](./docs/projects.md) before adding a project to `projects/` or a feature folder; `npm run check:projects` checks `projects-configs/` against it.

### Documentation
- Update the docs in the same change: `SPEC.md` and the diagrams in `docs/architecture/` when behaviour or structure changes, `docs/roadmap.md` when a feature is built (then run `npm run roadmap`), `docs/known-issues.md` when a problem is fixed or left open.
- Keep each fact in one place, and delete plans and reports once they are done.

---

## 4. Model & Budget Guidelines (Pragmatic Multi-Model Split)

- **Step Orchestrator:** Antigravity `Orchestrator` (or `Neon Medium`) / Claude Code `Sonnet (Medium)` / Codex CLI `GPT-6.2-Sol (Medium)`.
- **Architecture, tricky state/concurrency bugs, spec changes, final PR review:** Antigravity `Carbon (Medium/High)` / Claude Code `Opus (Medium/High)` / Codex CLI `GPT-6.2-Astra (Medium/High)`.
- **Scoped feature slices, adapters, tests, UI components:** Antigravity `Neon (Low/Medium)` / Claude Code `Sonnet (Low/Medium)` / Codex CLI `GPT-6.2-Sol (Low/Medium)` (or `GPT-6.1 Terra` for visual UI / E2E checks).
- **Boilerplate, CRUD, simple tests:** Antigravity `Hydrogen (Low/Medium)` / Claude Code `Haiku` or `Sonnet (Low)` / Codex CLI `GPT-6-Luna (Low/Medium)`.
- Always let **static tools** (`pyright`, `ruff`, `import-linter`, `tsc`, `eslint`, `pytest`, `vitest`) catch syntax, type, and boundary issues before spending review tokens on an LLM.
