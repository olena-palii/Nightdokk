---
name: writing-layout-tests
description: How to write layout tests for the frontend. Use before adding or changing a layout test, and before adding a page, menu, dialog or details that a layout test must open.
---

## What a layout test checks

One test opens every page state in a shared list on every screen and finds what is cut off, overlaps or leaves the screen. For a new page, or a menu, dialog or details that open on it, add a line to that list. Write a separate layout test only for something that test cannot see. A change that users can't see must not make the test fail.

## Pages with a Back button

One test checks every way to a page with a Back button. It changes what it finds on the first page, scrolls it, leaves, presses Back, and compares the page with how it was. For a new link or button to such a page, add a line to the list of transitions: the page it is on, the control, the page it opens, and the text after "Back to". Don't write a separate test for one filter or one page.

If the page comes back changed, don't put its state in the address to fix it. The page stays open while it is hidden, but its effects run again when it is shown. Look for an effect that resets the state.

## Screen sizes for layout tests

Use the shared screens. One file next to the layout tests holds their sizes, so import a screen by its name and don't write its numbers in a test. The sizes are what the browser leaves for the page, in CSS pixels.

- Monitor
- Laptop
- Tablet, landscape
- Tablet, portrait
- Phone
