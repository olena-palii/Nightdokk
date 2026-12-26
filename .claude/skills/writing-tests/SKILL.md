---
name: writing-tests
description: How to write tests. Use before adding or changing a test.
---

# Writing tests

## Real or fake

- **Database:** real, not mocked. A test that needs one creates an empty database in a temporary folder with the application's own migrations, not with tables written in the test. A property test migrates one database and copies the file for each scenario.
- **Git:** real, not mocked. A test of code that runs Git commands creates a small repository in a temporary folder.
  A property test that runs many scenarios may use a fake Git when its rule is not about Git, because Git takes most of the time. The fake must be able to fail, and Git failures must be among the scenarios.
- **Containers, AI agents, external services, and clocks:** fake.

## A test must be able to fail

Break the code the test covers, see the test fail, then restore the code. These mistakes let a test pass on broken code:

- **An empty list.** Before a loop over found elements, check that there is at least one.
- **An expected value from the code under test.** Write the value itself, such as `30 days`, not the constant the code uses.
- **A reply instead of a result.** After an action, check what changed, such as the new task on the board, not only the message about it.
- **Data that hides the mistake.** When the code picks one item, make the right one different from the first and from the default.
- **A "not shown" check alone.** Also check a case where the same thing is shown.

A refactoring must not make the test fail, unless the test checks a rule for all code.

## A test must pass on every computer

Set the language and the time zone that a test depends on. Don't write a path that only some computers have, such as `/opt/homebrew/bin/git`.

## Where a test goes

Pick the fastest check that can catch the problem:

- **A rule for all code:** a static check.
- **Logic:** a unit test.
- **A shared component:** one test next to the component.
- **Layout:** a browser test. Follow the `writing-layout-tests` skill.
- **Appearance:** no test. Look at it in the gallery.
