---
name: writing-tests
description: How to write tests. Use before adding or changing a test.
---

# Writing tests

## Real or fake

- **Database:** real, not mocked. A test that needs one creates an empty database in a temporary folder with the application's own migrations, not with tables written in the test.
- **Git:** real, not mocked. A test of code that runs Git commands creates a small repository in a temporary folder.
- **Containers, AI agents, external services, and clocks:** fake.

## Where a test goes

Pick the fastest check that can catch the problem:

- **A rule for all code:** a static check.
- **Logic:** a unit test.
- **A shared component:** one test next to the component.
- **Layout:** a browser test.
- **Appearance:** no test. Look at it in the gallery.

## Screen sizes for layout tests

The sizes are what the browser leaves for the page, in CSS pixels.

- **Monitor:** 1920 × 995
- **Laptop:** 1436 × 864
- **Tablet, landscape:** 1210 × 750
- **Tablet, portrait:** 834 × 1120
- **Phone:** 412 × 847
