---
name: writing-designs
description: How to write the design of a feature or a change, and show it to the owner as a page with decisions. Use when asked for a design, before planning or building something new, and when changing a design. Do not use for a bug fix that changes no behavior.
---

# Writing a design

A design describes one idea and its direction, so that the owner can approve or reject it. It is made of small parts, and the owner decides on each part separately.

It is not a specification. Guarantees, acceptance criteria and technical details have their own documents.

## 1. Keep it small

One design is one story: something the owner can use when it is built, even if nothing after it is ever built. It has at most 7 parts.

List the parts before you write. Split the design when it:

- has more than 7 parts, or
- mixes things that work without each other, such as splitting a ticket and showing a plan.

To split, make a short table: the name of each design, one sentence on what it gives, and which other design it needs. Prefer designs that need nothing from each other, so that work on them can go on side by side.

Then write only one of them: the one the owner named, or else the one that is useful first. Put the table in your answer, not in the design. The owner can change the order.

## 2. Find out what is true

Read what the project says about the topic: how it works today, what was decided, what the words mean, and the screens that change. What is planned or shown only in a prototype is not built.

A decision that the owner has made stays as it is. If two sources contradict each other, ask in Questions, and name both sources in your answer.

If an approved design already covers the request, write the new one anyway, and leave out what the request does not need. A part that only repeats an approved decision gets `**Decision:** approved`. Say in your answer which design it comes from, and what is new.

## 3. Write it

Save the design as `<name>.md` where the project keeps its designs, or in `docs/designs/` if it says nothing, with the pictures in a folder `<name>/` next to it. Write each paragraph, bullet and question on one line. The design is in English, like all documents of the project. The buttons of the page are in Ukrainian, and the tool adds them.

Work in a branch of your own and commit the design there, so that it is not lost. It reaches `main` only after it is approved, or when a manager's rules allow it earlier.

````markdown
# <Name of the feature or change>

Status: <not approved, approved or built>

## Goal

<What we are making.>

## Why

<Why it is worth making.>

**Decision:** waiting

## Words

- **<Word>:** <what it means here>

## Design

### <Part>

![<short name of the picture>](<name>/<file>.png)

*Added: **<element>**.*

<What it is for, and in one sentence what a press does.>

**Decision:** waiting

## Risks

| What may happen | What we do about it |
| --- | --- |

**Decision:** waiting

## Limitations

- <What the owner may expect and will not get>

**Decision:** waiting

## Questions

1. <Question>? **Suggestion:** <answer, and why>. **Changes:** [<Part>](#<part>)
````

| Section | Limit |
| --- | --- |
| Goal, Why | 40 words each |
| Words | 5 words, 20 words to explain each. Only those a reader needs and does not see explained on a screen |
| Design | 7 parts |
| One part | 100 words and 5 bullets, 15 words in a bullet |
| Risks, Limitations, Questions | 5 each. 35 words for a risk, 25 for a question, 35 for its suggestion |

Leave out Words, Risks, Limitations or Questions when there is nothing to say. Pictures, captions and diagrams do not count.

When a part is over its limit, split it. When there are too many parts, split the design. Never drop something important to fit.

### Parts

A part is about one thing that the owner can approve or reject on its own. Its title names it, such as "Pause all button". Link to another part instead of repeating it: `[States of a run](#states-of-a-run)`. In the link, everything except letters and digits becomes a hyphen. Do not link to other documents: name them in your answer.

Keep things that make sense only together in one part, such as a list on a screen and the rules for that list.

Show what can be shown, then add the few words that are still needed:

- **A change on a screen:** a picture. Below it, what the change is for, and one sentence on what a press does. Longer behavior is a part of its own.
- **Steps, or things that affect each other:** a diagram.
- **Several things with the same properties:** a table that answers one question.
- **States:** one part with a table of each state, what it means, and what the user can do in it. Add a diagram when the way between them is not obvious. Other parts only use the names.

A rare case stands in the part it concerns, and only if the owner might decide differently because of it. At most 2 for each part. The others belong in the acceptance criteria.

### Risks, limitations and questions

- **A risk** is something bad that may happen because we build it this way. How the feature behaves is not a risk.
- **A limitation** is something the owner may expect and will not get. When a rule says "all", say here what it leaves out.
- **A question** is a choice with real consequences that only the owner can make. See [Your own choices](#your-own-choices). Write the design as if your suggestion were accepted. **Changes** names the parts that another answer would change.

### Your own choices

Whatever the owner did not ask for and no approved decision says is your own choice. List all of them before you build the page, and never leave one unmentioned:

- **Make it a question** when another answer would change what the owner can do, what they must wait for, what happens to their work, or what it costs. For example: does new work wait during a pause, or start at once?
- **Name it in your message** when it is smaller and easy to change, such as where a button stands or whether it asks again.

If there are more than 5 questions, the design is too big: split it.

### Words and sentences

- Start from what the owner asked. Add no modes, states, numbers or settings of your own. If one is needed, ask about it.
- One statement in each bullet. No chain of conditions: use two bullets or a table.
- One name for one thing in the text, pictures and diagrams.
- Name a state by what it means for the user: "Could not pause", not "Pause not confirmed".
- Write "the system", not the name of the product.
- Use everyday words and short sentences. Say each thing once.
- Leave out what stays as it is, and how the system does it inside.
- Do not write "To confirm".

## 4. Make the pictures

Take real screenshots. When the change is not there yet, add it quickly to the prototype in a throwaway copy, with the existing components and made-up data. No logic. Use a Git worktree of your own for it. Remove the change afterwards and commit nothing of it. If the prototype already shows the screen, use it as it is and say so in your answer.

- `docs/development.md` says how to start the prototype. Use a free port, and check that the page shows your change, because another copy may already run on the usual port.
- Light theme, a window 1360 pixels wide, `deviceScaleFactor: 2`, PNG.
- Take the screenshot of the whole visible page, and cut it only with `--crop` of the tool below, so that the positions stay right. Leave just enough around the change to recognize the screen, at most 1,500 pixels wide, because a wider picture is too small to read on the page. A narrow strip without the rest of the screen says nothing: keep the title of the screen and a few rows of its content.
- The caption starts with "Added", "Removed" or "Changed", and names everything new in the picture. "Added" means that the built product does not have it.
- Use two pictures, before and after, only when something moves or disappears.

### Focus

Always mark the change with `focus.mjs` from the folder of this skill, so that all pictures look the same. It draws a red outline and dims the rest. Run it from the root of the project. Both tools need the packages in `frontend/node_modules`, so install them first in a new worktree (`npm ci` in `frontend/`):

```bash
node <folder of this skill>/focus.mjs <in.png> <out.png> x,y,width,height,radius [more areas] [--crop x,y,width,height]
```

- One area for each thing that changed. Two or more get numbers: use them in the caption, such as "Added: 1. **Pause all**, 2. **Resume all**."
- Take the position from the browser with `boundingBox()`, and the radius from the `border-radius` of the element, so that the outline follows its shape. Never guess them.
- All values are pixels of the picture: with `deviceScaleFactor: 2`, multiply what the browser says by 2.
- When a whole screen is new, use no focus. Neither for a dialog that already dims the page behind it: crop to the dialog.

### Diagrams

Use Mermaid in the Markdown file, with a caption that says in a few words what it shows, such as "*From Pause all to Resume all.*" At most 6 boxes, no crossing arrows. Its text must be readable without enlarging it, so prefer top to bottom when it gets wide.

## 5. Check it

1. Read each part alone. If it is not clear without the others, fix it.
2. Delete every sentence without which the owner would decide the same.
3. Look for gaps: what the owner does right after this, such as a restart of the computer, what happens to things created later, and what two actions at once do. A gap becomes a sentence in its part, a limitation or a question.
4. Build the page, and look at every picture and diagram on it:

   ```bash
   node <folder of this skill>/page.mjs <design>.md <design>.html
   ```

   The page is not committed. Save it in a folder that Git ignores, such as `artifacts/`. The tool checks the limits and the format, and builds nothing until they are right.
5. Give the text and the pictures to an agent that has not seen the request or this skill. It explains each part in its own words, and lists what it had to guess. Reword what it got wrong, and leave out guesses about rare cases. Once is enough. Then build the page again and look at it.
6. If there was an older design, let another agent compare the two and list each decision that was lost or changed.

## 6. Show it and take the decisions

Give the owner the file of the page, and do not publish it online. Write a short message with it, in the owner's language:

1. What they get, in one or two sentences.
2. The link to the page, and that they press the buttons and paste the copied decisions back to you.
3. How many questions wait. Do not repeat them, they are on the page.
4. Your own smaller choices, one line each.
5. What has to be built before this, if anything, and what you did not check.

Every part has buttons to approve or reject it with a reason, and the owner copies the decisions back to you. Only the owner decides.

- Write each decision into the design: `**Decision:** approved` or `**Decision:** rejected: <reason>`.
- After a rejection, rewrite only that part, and set it to `waiting`.
- When a change affects an approved part, set that one to `**Decision:** waiting: <why, in one sentence>`. Without the reason the page may still show the old decision.
- When a question is answered, update its parts and delete the question.
- Build the page again, and name the parts that wait.

The work on the feature starts when every part is approved and no question is open. Only a manager may start earlier, when its own rules call the design simple.
