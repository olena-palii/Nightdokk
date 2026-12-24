---
name: nightdokk-review
description: Review a Nightdokk pull request, branch, or uncommitted diff against the project's rules, and report what no automatic check catches.
---

# Nightdokk review

Find the problems below in the change. Leave out what static analysis catches.

**Code**

- Code that nothing needs now: a fallback, support for an old version or format, handling of input that cannot occur, or an option nobody sets. The prototype may be ahead of the product.
- One concept with two names or two types, or an outside program with two adapters.
- A type that can hold a state that must not exist: optional fields that are only set together, or a flag where a tagged union belongs.
- A dependency that is optional only for the tests.
- Outside input parsed anywhere but where it enters, or a `cast` after that.
- Session state kept anywhere besides SQLite, such as in a dict in memory.

**UI**

- A variant of a component that only the gallery uses.
- A run or an issue whose id is shown but which the user cannot open.
- A comparison without its metric, period, sample size, baseline, or the groups compared.

**Tests**

- A test that checks internal state or a private helper instead of what a user or caller sees.
- A test that covers several behaviors, or whose name does not say what broke.
- A test that repeats a table from the code, or what another level or a `ui/` component's own test checks.

## Report

Group the findings by severity, each with its file and line:

- **Blocker:** a bug, a security or isolation breach, or a broken state rule.
- **Suggestion:** a simpler design, a narrower type, or a missing test worth having.

If there is nothing to report, say so in one line.
