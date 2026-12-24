---
paths:
  - "backend/tests/**"
  - "frontend/src/**/*.test.{ts,tsx}"
  - "frontend/e2e/**"
  - "scripts/**/*.test.mjs"
---

# Tests

- Use real SQLite files and real Git repositories. Fake only `podman`, `claude`, `codex`, and clocks.
- Test at the cheapest level: a rule for all code in a static check, logic in `domain/`, a `ui/` component once in `ui/`, layout in Playwright, looks by eye in the gallery.
