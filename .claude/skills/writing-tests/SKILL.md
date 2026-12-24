---
name: writing-tests
description: How to write tests. Use before adding or changing a test in the backend, the frontend, or `scripts/`.
---

# Writing tests

## Real or fake

- **SQLite and Git:** real, but temporary. Create a new database and a new repository in `tmp_path`, never use the existing ones.
- **`podman`, `claude`, `codex`, and clocks:** fake.

## Where a test goes

Pick the cheapest level that can catch the problem:

- **A rule for all code:** a static check.
- **Logic:** a unit test in `domain/`.
- **A shared component:** one test in `ui/`.
- **Layout:** Playwright.
- **Looks:** no test, check by eye in the gallery.
