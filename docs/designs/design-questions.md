# Questions about a design

Status: approved. Built in the prototype, not yet in the product (`home-page` in the [roadmap](../roadmap.md)).

## Goal

When something in a design is doubtful, you see the questions first and the design right below them. You answer in one place, whoever asks.

## Why

Questions of a manager open the manager, and a design opens by itself. So a question about a design has no place where you see both.

**Decision:** approved

## Words

- **Project lead:** the manager that you talk with about a whole project.
- **Design reviewer:** a helper agent that checks a design before you see it.

## Design

### On Home

![A design with two questions, opened on Home](design-questions/home.png)

*Added: the questions above the design, and the button **Answer** in its row.*

| What waits for you | Button | What opens |
| --- | --- | --- |
| A design with questions | Answer | The questions, then the design |
| A design without questions | Read | The design with **Approve** |
| Questions that belong to no design | Answer | All questions of that manager or of the lead |

The row names who asks: the lead or a manager.

**Decision:** approved

### On the page of the design

![The tab Questions on the page of a design](design-questions/page.png)

*Added: the tab **Questions** with the number of open ones.*

The page opens on **Overview**. The tab is there only while something is open. Answered questions stay in **History**.

**Decision:** approved

### Who asks

- A question belongs to the design.
- The lead or the manager of the board can add it.
- The manager's **Questions** tab shows its own questions, then those of its designs.
- Answered in one place, it is gone in the others. Home shows it only once.

**Decision:** approved

### After your answers

| Who approves designs | What happens |
| --- | --- |
| Auto | The design is approved with your answers, and work starts |
| Always you | **Approve** appears once the answers are in the design |

The writer puts the answers into the design. If an answer changes more than its own point, the design reviewer checks it again. You hear about it only when a new doubt comes up.

**Decision:** approved

## Risks

| What may happen | What we do about it |
| --- | --- |
| You answer a part of the questions | The rest stays in **Needs you**, and the design waits |
| You want to talk instead of answering | **Continue discussion** opens the chat about this design |

**Decision:** approved

## Limitations

- The setting of who approves designs is not in the prototype yet. The prototype behaves as Auto.
- The design reviewer does not check the design again in the prototype.

**Decision:** approved
