---
name: code-review
description: Review Nightdokk code changes for architectural boundary violations, invalid states, YAGNI/speculative code, container security invariants, and test quality.
---

# Nightdokk Code Review Skill

Use this skill when reviewing a PR, branch, or uncommitted diff in **Nightdokk**.

## 1. Run Deterministic Gates First
Never waste review effort on things static analysis catches. Verify or require that these pass:
- `npm run check` from the repository root, which runs every check that CI runs ([`docs/development.md`](../../../docs/development.md#available-npm-scripts-from-repo-root) lists them)
- `npm run test:layout` for UI and layout changes

## 2. Review Checklist (High-Signal Judgment Only)

1. **Layer & Dependency Boundaries (`docs/architecture/README.md`):**
   - Does `core/` stay pure (no I/O, no FastAPI, no SQLite, no subprocess)?
   - Does `api/` avoid importing `adapters/` directly?
   - Are new flags added to `core/flags.py` instead of raw `os.getenv` calls?

2. **Make Invalid States Unrepresentable (`AGENTS.md`, Code):**
   - Are there all-optional bags (`T | None = None`) where a discriminated union or required parameter belongs?
   - Are correlated optionals grouped into a single record?
   - Are external inputs (YAML, HTTP, CLI JSON) parsed once at the boundary?
   - Do all session state changes go through `core/state_machine.py`?

3. **YAGNI & Dead Code:**
   - Are there speculative fallback branches, backward-compat shims, or unused helpers?
   - Is there only one canonical representation and execution path?

4. **Security & Isolation Invariants (`SPEC.md` §2.2, §4; `AGENTS.md`, Backend):**
   - Does any container mount the SQLite DB, host `.git`, SSH keys, or push credentials?
   - Is raw agent stdout/stderr written to `/artifacts/<session_id>/stream.jsonl` rather than SQLite `events`?

5. **Test Quality (`AGENTS.md`, Tests):**
   - Are SQLite and VCS tests using real temp databases/repos instead of brittle mocks?
   - Do tests verify behavior and invariants rather than implementation details?
   - Is each check at the cheapest level that can catch it: a type or lint rule for a rule, a `domain/` function test for logic, Playwright for layout?
   - Does a test repeat what another level already checks, or what a `ui/` primitive's own test checks?
   - Does one test cover one behavior, with a name that says what broke?

6. **Frontend UI & Layout (`AGENTS.md`, Frontend):**
   - **Scroll ownership:** Are navigation/tabs outside scroll containers with no document-level overflow?
   - **Reuse & boundaries:** Were `frontend/src/ui/` primitives and semantic theme tokens (`--color-*`) reused instead of custom lookalikes or raw colors?
   - **Navigation & references:** Do links/Back navigation preserve entity, version, filter, and origin across refresh, and are visible run/issue IDs actionable?
   - **Analytics clarity:** Do comparisons clearly state metric, time period, sample size, baseline, and compared groups?

## 3. Output Format
Report findings grouped by severity:
- **Blocker:** Security/isolation breach, broken state invariant, layer violation, or bug.
- **Suggestion:** Simpler design, narrower type, or missing high-value test.
- Keep comments concrete with file paths and line numbers. If everything is clean, say so briefly.
