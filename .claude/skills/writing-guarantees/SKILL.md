---
name: writing-guarantees
description: How to write the guarantees of a design. Use before writing, changing or reviewing a list of guarantees or invariants. Do not use for acceptance criteria.
---

# Writing guarantees

A guarantee is a statement that always stays true, whatever happens. There are two kinds:

- **True at every moment.**
- **True in the end,** when all work is finished.

## 1. Find the guarantees

Ask what could go wrong in the design and do real harm. These questions help:

- **Idempotence:** does repeating an operation leave the result unchanged?
- **Round trip:** do an operation and its inverse preserve the information, such as saving and reading back?
- **Invariant:** which condition remains true after an operation? For example, sorting keeps every item.
- **Relationship:** do different operations produce equivalent outcomes? For example, reversing a list twice returns the original list.
- **Consistency:** does one fact agree in every place that shows or stores it? For example, the number at the top of a board equals the number of cards on it.
- **Concurrency:** what if two operations happen at once?
- **Partial failure:** what is lost or half saved after a failure or a restart?
- **Liveness:** can something wait forever?
- **Resource leak:** can something go on when it should have stopped?
- **Stale data:** can the user see something that is no longer true?
- **Refusal:** what must the system never refuse?
- **Own initiative:** what must the system never do by itself?

If the design cannot keep a guarantee, change the design. If the harm is too small for that, write it down as an accepted limit.

## 2. Check each guarantee

- **It can break.** Name the steps that would break it. If you cannot, delete it.
- **It has one condition.** If a test of it fails, you know what broke. Exceptions after "only if" are fine.
- **It names what the cases have in common, not every case.** Write "Only a Working session has a running container", not "A Paused, Done, Failed or Cancelled session has no running container".
- **It is always true, not only after one action.** "A Cancelled session has no running container" is a guarantee. "When you press Cancel, the container stops" describes behavior.
- **It fits the design.** Look for steps that the design allows and that break the guarantee. If there are any, correct the design or the guarantee.
- **It has one meaning.** Define its words, and try to read it wrongly.
- **A test can check it.** Say what the test looks at, and when.

## 3. Check the list

After every change, read the whole list again:

- **Not redundant.** Delete a guarantee that follows from the other guarantees alone.
- **Not too weak.** Imagine a broken system that does real harm and still keeps every guarantee. If you can, one is missing. For example, a sort that deletes half of the list still returns a sorted list.
