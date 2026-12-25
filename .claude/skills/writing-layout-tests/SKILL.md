---
name: writing-layout-tests
description: How to write layout tests for the frontend. Use before adding or changing a layout test, and before adding a page, menu, dialog or details that a layout test must open.
---

# Writing layout tests

A change that users can't see must not make the test fail.

## What a layout test checks

One test opens every page state in a shared list on every screen and finds what is cut off, overlaps or leaves the screen. For a new page, or a menu, dialog or details that open on it, add a line to that list. Write a separate layout test only for something that test cannot see.

## Screen sizes for layout tests

Use the shared screens. One file next to the layout tests holds their sizes, so import a screen by its name and don't write its numbers in a test. The sizes are what the browser leaves for the page, in CSS pixels.

- Monitor
- Laptop
- Tablet, landscape
- Tablet, portrait
- Phone
