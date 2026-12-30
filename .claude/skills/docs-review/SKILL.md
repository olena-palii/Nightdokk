---
name: docs-review
description: How to review text. Use for changes to any Markdown file, including documentation, skills, and agent instructions. Do not use for code or tests.
---

# Documentation review

Find text that is wrong, or that would make a person or an agent do the wrong thing.

## What to read

Read the diff and the section around each change. For a skill, read the whole skill. Open another file only to check a statement in the diff.

## What to check

- **Purpose:** does the change solve the problem it was made for?
- **Facts:** does the project work the way the new text says?
- **Contradictions:** does the rest of the text you read say the opposite?
- **Lost information:** did the change delete something that is still needed?
- **Reasons:** does a new rule that the user can notice say why, and did the user agree to it? If not, it belongs under **Open** in the decisions of `docs/roadmap.md`.
- **Instructions:** can an agent follow the words exactly and still do the wrong thing? Give an example task.

## Do not report

- Style, or wording that is clear enough.
- Topics and rare cases that the text could also cover.
- Problems that existed before the change.

## For every finding, describe

- The file and line.
- What goes wrong because of the text.
- The smallest fix.

## When to stop

One reviewer is enough. After a fix, check only the fix.

A review without findings is better than one with findings you are not sure of.
