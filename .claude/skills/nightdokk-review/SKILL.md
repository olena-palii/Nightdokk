---
name: nightdokk-review
description: Review a Nightdokk pull request, branch, or uncommitted diff against the project's rules, and report what no automatic check catches.
---

# Nightdokk review

Check the change against every rule in `CLAUDE.md` that it touches. Leave out what static analysis catches.

Check these too:

- Does a test repeat what another level already checks, or what a `ui/` component's own test checks?
- Can the user open every run and issue whose id is shown?
- Does a comparison state its metric, period, sample size, baseline, and the groups compared?

## Report

Group the findings by severity, each with its file and line:

- **Blocker:** a bug, a security or isolation breach, or a broken state rule.
- **Suggestion:** a simpler design, a narrower type, or a missing test worth having.

If there is nothing to report, say so in one line.
