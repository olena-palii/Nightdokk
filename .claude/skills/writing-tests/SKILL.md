---
name: writing-tests
description: How to write tests. Use before adding or changing a test in the backend, the frontend, or `scripts/`.
---

# Writing tests

## Real or fake

- **SQLite and Git:** real. Create a new database and a new repository in `tmp_path`. Never use an existing one.
- **`podman`, `claude`, `codex`, and clocks:** fake.

## Where a test goes

Pick the fastest check that can catch the problem:

- **A rule for all code:** a static check.
- **Logic:** a unit test in `domain/`.
- **A shared component:** one test in `ui/`.
- **Layout:** Playwright.
- **Appearance:** no test. Look at it in the gallery.
