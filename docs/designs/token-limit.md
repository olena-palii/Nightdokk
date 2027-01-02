# Limits of a run

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`run-budget` and `limit-settings` in the [roadmap](../roadmap.md)).

## Goal

A limit stops a run that got stuck, and leaves all others alone.

## Why

Today Claude has a limit in dollars and Codex one in tokens. With a subscription you do not pay these dollars, so nobody knows which number is right.

## Words

- **Round:** the work, its checks and its review, once.
- **Token:** a small piece of text. AI companies count usage in them.

## Design

### Three limits

![The limits in Settings](token-limit/settings.png)

*Changed: **Tokens** count for every AI. The limit in dollars goes away.*

| Limit | At the start | What counts |
| --- | --- | --- |
| Rounds | 7 | Each time the work goes back |
| Tokens | 3 million | What the AI read for the first time, and wrote |
| Time | 3 hours | Only while agents work, not while the run waits |

They are the same for all runs, and you can change them. Helper agents have the same limits for tokens and time. A single review agent can also have limits of its own for rounds, tokens and time, empty at the start: what it uses counts for the run too, and at its own limit only it stops, its findings so far go to the run agent, and the run says that this review was cut off.

A review agent can also have a smaller limit of its own. At the start it has none.

The lead and the managers have none of these limits. They lead work for weeks.

### Why these numbers

We measured 37 sessions of the last six days that made exactly one pull request, as a run does:

| | Half needed less than | Nine of ten needed less than | The most |
| --- | --- | --- | --- |
| Time | 0.7 hours | 2.2 hours | 3.8 hours |
| Tokens | 0.3 million | 0.8 million | 1.5 million |

The tokens of their reviewers are not in these numbers, so the limit is higher. When there are enough real runs, we check the numbers again.

## Risks

| What may happen | What we do about it |
| --- | --- |
| A large task reaches a limit although all goes well | The run asks you, and one press continues it |
| An agent hangs, long before the limit | It is stopped after 20 minutes without a sign, as today |

## Limitations

- The price in dollars is still shown in Statistics, but it stops nothing.
- Text that the AI reads again does not count, because it is much cheaper.
