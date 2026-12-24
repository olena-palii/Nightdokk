---
name: writing-tests
description: How to write Nightdokk tests. Use before adding or changing a test in the backend, the frontend, or `scripts/`.
---

# Writing tests

- Do not mock SQLite or Git. Create a temporary database and a temporary repository in `tmp_path`, never the ones in use. Fake only `podman`, `claude`, `codex`, and clocks.
- Test at the cheapest level: a rule for all code in a static check, logic in `domain/`, a `ui/` component once in `ui/`, layout in Playwright, looks by eye in the gallery.
