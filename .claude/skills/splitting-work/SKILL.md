---
name: splitting-work
description: How to split work into pull requests that are easy to review. Use before giving a story or a larger task to agents, and when a task turns out bigger than planned. Do not use it to split an idea into stories or a design into parts.
---

# Splitting work into pull requests

A large change is hard to review: each round finds something new in another corner. In this project, 11% of the changes with fewer than 300 lines of code needed more than 3 rounds of review. Above 300 lines it was 35%. Tests, documents and generated files are not counted.

## Who decides

- **The manager** splits the work before it starts, and gives it to agents as tasks. A run of Nightdokk makes one pull request, so there each part is a task of its own. A session may get several parts of one topic and open a pull request for each, one after another.
- **The coordinator of a run, or the agent that does the task,** keeps to its topic. If a part turns out too big, a session splits it into more pull requests itself. A run finishes a piece that works by itself and tells the manager what is left, and starts no tasks for the rest. Without a manager, it tells the owner.

## How to split

1. Write one sentence on what each pull request makes true. If the sentence needs "and", these are probably two pull requests.
2. Cut where one piece works without the next one, as in the examples below.
3. Put the riskiest piece alone: starting and stopping, deleting, moving data, money, security. It gets the most careful review, and nothing else should distract from it.
4. Say for each part which other part it needs. Parts that need nothing from each other and touch different files can go side by side.

Each part:

- leaves `main` working, also if the next part never comes,
- shows the user nothing half finished,
- brings its own tests,
- can be explained without the other parts.

## How big

Aim for at most about 300 lines of code, without tests, documents and generated files. This is a guess before the work and not a limit that stops an agent. Above 500, look for a cut once more.

Keep a larger change whole when:

- it repeats one simple change in many files, such as a new name,
- a part alone would be wrong or unsafe, such as a deletion without the check before it,
- a part alone could not be tested, or nothing would use it for a long time.

Then write the reason in the task.

## Examples

**By action.** "A run publishes its work on GitHub" became:

1. Search the commits for secrets.
2. Push the branch and open the pull request.
3. Read the checks and judge them.
4. Send a conflict back to work.
5. Send comments back to work.
6. Merge with one press.

Parts 4 and 5 were one pull request of 2,685 changed lines, tests included. They work without each other, so they should have been two.

**By risk.** "Copy the database before an update and restore it safely" was one pull request and needed 25 rounds of review, almost all about one file. Its sentence has an "and". Better:

1. Make a copy and check that it is complete.
2. Restore a copy, also after a crash in the middle.

Part 2 is the risky one and gets a review of its plan before the code.

**From the inside out.** "A button that returns to the previous version":

1. The action on the server with its tests. No page shows it yet.
2. The button and its states on the page.
3. The row in the history.

Parts 2 and 3 need part 1, and not each other.

**Move first, then change.** To change a rule in a file that is badly organized:

1. Move the code and change nothing in what it does.
2. Change the rule.

In one pull request, the reviewer cannot tell a moved line from a changed one.

## Bad cuts

- **By layer without a result:** "all tables", "all endpoints", "all pages". Mistakes show only at the end, when everything meets.
- **Code now, tests later.** The first part cannot be trusted.
- **By number of lines.** Half of a function is not a part.
- **Many tiny pull requests that only make sense together.** The reviewer has to read all of them at once anyway.

## When review does not end

When a third review still finds new problems, follow the `merging` skill. Look where they are:

- **In different places:** the pull request is too big. Make it smaller.
- **Always in the same place:** the solution is wrong, and a smaller pull request does not help. Stop correcting it and go back to the plan. If actions can overlap or fail halfway there, use the `designing-complex-logic` skill.
