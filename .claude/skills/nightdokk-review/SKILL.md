---
name: nightdokk-review
description: Review a Nightdokk pull request, branch, or uncommitted diff against the project's rules, and report what no automatic check catches.
---

# Nightdokk review

Check the change against `CLAUDE.md` and `.claude/rules/`. Leave out what static analysis catches.

**Code**

- Does each concept have one name and one type, and each outside program one adapter?
- Can a type hold a state that must not exist: optional fields that are only set together, or a flag where a tagged union belongs?
- Is a dependency optional only for the tests?
- Is outside input parsed once, where it enters, with no `cast` after that?
- Is session state kept anywhere besides SQLite, such as in a dict in memory?

**UI**

- Is there a variant of a component that only the gallery uses?
- Can the user open every run and issue whose id is shown?
- Does a comparison state its metric, period, sample size, baseline, and the groups compared?

**Tests**

- Does a test check internal state or a private helper instead of what a user or caller sees?
- Does each test cover one behavior, with a name that says what broke?
- Does a test repeat a table from the code, or what another level or a `ui/` component's own test checks?

## Report

Group the findings by severity, each with its file and line:

- **Blocker:** a bug, a security or isolation breach, or a broken state rule.
- **Suggestion:** a simpler design, a narrower type, or a missing test worth having.

If there is nothing to report, say so in one line.
