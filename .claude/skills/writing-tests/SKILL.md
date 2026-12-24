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

Use the shared screens. One file next to the layout tests holds their sizes, so import a screen by its name and don't write its numbers in a test. The sizes are what the browser leaves for the page, in CSS pixels.

- Monitor
- Laptop
- Tablet, landscape
- Tablet, portrait
- Phone

Write a size in the test itself only when the test needs that exact size, such as a width where the layout changes or a very short window.
