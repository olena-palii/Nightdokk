# Mentions of a design

Approved on 2026-12-31. Built already: an ID in the text of a design opens that design, and the top of the page of a design names the designs that mention it. That line moves to the end of the overview. The rest is not built yet. The prototype gets it first.

## Goal

When you read the ID of a design in a text, you can open that design. When you open a design, you see where it is mentioned.

## Design

- The ID of a design, such as `design-12`, opens the design when it stands in the description of a ticket, in a comment on a ticket or in the text of another design.
- You write the ID as normal text. There is no button for it.
- You can mention any design, also a closed one.
- An ID that no design has stays normal text.
- The overview of a design ends with **Mentioned in**: the tickets and designs that mention it. Each one opens with a click. Without mentions the section is not there.
- Only the latest text counts. A ticket or a design is listed once, however often it has the ID.
- A mention changes nothing else: no status, no plan and no manager.

## Guarantees

1. "Mentioned in" lists exactly the tickets and the other designs whose latest text has the ID of the design.
2. A design never lists itself under "Mentioned in".

## Acceptance criteria

- When I write the ID of a design in a description or a comment, I can open the design from there
- When I read a design that names another one, I can open the other one
- When I open a design, I see at the end of its overview every ticket and design that mentions it, and can open each of them
- When a ticket or a design no longer has the ID in any of its texts, it is no longer listed
- I can read and use all of this on a phone, a tablet and a computer
