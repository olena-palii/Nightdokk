# New project checklist

What a new project gets from its first commit, so nothing has to be remembered later. Nightdokk has each item not marked *planned*; copy its config instead of starting again.

## 1. Codebase shape

- Strict types: TypeScript `strict` with ESLint `strictTypeChecked`, and pyright `strict`
- Feature folders with size limits for files, folders, and functions; a limit may only go down
- An architecture model with an import-boundary check and no import cycles
- No comments in code, enforced by lint; a workaround becomes a fix or a row in `docs/known-issues.md`
- No dead code: knip for TypeScript, vulture for Python

## 2. Static analysis

- Formatters: Prettier (140 columns) and ruff format. The commit hook formats the staged files itself; CI only checks
- Linters: ESLint and ruff, with a cognitive complexity limit
- Duplicate code: jscpd on prepared copies, with an empty allow-list and no ignore comments
- Security: ruff's bandit rules, ESLint security and SQL plugins, `npm audit`, `pip-audit`, and gitleaks as a pinned binary with a checksum
- Dependencies: lockfiles installed with `--frozen` or `--locked`, and only releases at least 7 days old (`min-release-age=7`, uv's `exclude-newer = "7 days"`)

## 3. Testing

- Integration and end-to-end tests before unit tests; Playwright runs each test once and bans brittle queries
- Property tests for pure logic, required by a check, and a model-based test for each state machine
- A committed `schema.sql` that the migrations must reproduce
- *Planned:* mutation tests once there are enough tests to measure

## 4. Runtime

- *Planned:* logs and traces carry the run and session they belong to
- The database is copied before a migration changes it
- *Planned:* a restart waits for work in progress

## 5. Feedback loop

- The hooks and CI call the same npm scripts
- Lefthook: quick checks on staged files before a commit, the commit message, and the branch name and architecture check before a push
- Branch names, commit messages and pull request titles follow Conventional Commits, checked from one list of types; pull request description checks; squash merges
- `.git-blame-ignore-revs` lists commits that only reformat
- Agents run in a container image (*planned:* pinned) with no host secrets, skills, or MCP servers

## 6. Agent judgment

- A rule is a check where a check can decide it. Otherwise it goes in `.claude/rules/` for the files it concerns, or in a skill for the task it concerns; `CLAUDE.md` holds only what every session needs

## Private repository

GitHub Actions minutes are paid, so CI does as little as it can:

- Runs on pull requests only, not again on `main`, and the ruleset does not require a branch to be up to date
- A draft runs nothing, and a new push cancels the previous run
- The first job reads the changed files and skips the jobs they don't need, so a docs-only change runs one job
- Few jobs, because each is billed rounded up to a whole minute: the title check runs in the repository job, and the frontend checks and Playwright share one install
- `node_modules` and the Playwright browsers come from caches made on `main`
- The heavy checks run locally in the hooks; CI repeats them because `--no-verify` skips the hooks
- GitHub's secret scanning is paid, so gitleaks scans instead; Dependabot alerts are free and on

## Public repository

Actions minutes are free, so the heavy work moves to CI:

- The hooks stay quick (format, lint, and type-check the staged files); full test suites, end-to-end tests, and deep property and mutation runs go to CI
- CI may also run on `main` and across a matrix
- Turn on GitHub's secret scanning and push protection, which are free here
- Everything is public: no secrets or private paths in logs, pull request descriptions, or test fixtures
