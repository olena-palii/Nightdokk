---
name: writing-tests
description: How to write tests. Use before adding or changing a test.
---

# Writing tests

When a new test passes, break the code it covers and see the test fail. Write out the expected value, don't compute it with that code.

## Real or fake

- **Database:** real, not mocked. A test that needs one creates an empty database in a temporary folder with the application's own migrations, not with tables written in the test.
- **Git:** real, not mocked. A test of code that runs Git commands creates a small repository in a temporary folder.
- **Containers, AI agents, external services, and clocks:** fake.

## A test must be able to fail

Break the code the test covers, see the test fail, then restore the code. These mistakes let a test pass on broken code:

- **An empty list.** Before a loop over found elements, check that there is at least one.
- **An expected value from the code under test.** Write the value itself, such as `30 days`, not the constant the code uses.
- **A reply instead of a result.** After an action, check what changed, such as the new task on the board, not only the message about it.
- **Data that hides the mistake.** When the code picks one item, make the right one different from the first and from the default.
- **A "not shown" check alone.** Also check a case where the same thing is shown.

## Where a test goes

Pick the fastest check that can catch the problem:

- **A rule for all code:** a static check.
- **Logic:** a unit test.
- **A shared component:** one test next to the component.
- **Layout:** a browser test.
- **Appearance:** no test. Look at it in the gallery.

## What a layout test checks

One test opens every page state in a shared list on every screen and finds what is cut off, overlaps or leaves the screen. For a new page, or a menu, dialog or details that open on it, add a line to that list. Write a separate layout test only for something that test cannot see.

## Screen sizes for layout tests

Use the shared screens. One file next to the layout tests holds their sizes, so import a screen by its name and don't write its numbers in a test. The sizes are what the browser leaves for the page, in CSS pixels.

- Monitor
- Laptop
- Tablet, landscape
- Tablet, portrait
- Phone
