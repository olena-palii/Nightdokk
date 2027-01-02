# Accounts

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`provider-sign-in` in the [roadmap](../roadmap.md)).

## Goal

You see which AI companies the system can use, sign in to them, and switch one off, for example when you end a subscription.

## Why

Without a switch, work that needs Codex waits for a sign-in that never comes. And you sign in today with a command in the terminal.

## Words

- **AI company:** Claude, Codex or Antigravity, each with its own account.

## Design

### The list

![The tab Accounts in Settings](accounts/list.png)

*Added: the tab **Accounts** in Settings.*

Each company has one row: its state, the name, your plan, and a switch.

| State | What you can press |
| --- | --- |
| Works | **Sign out** |
| Signed out | **Sign in** |
| No limit left, until 19:40 | Nothing, it goes on by itself |
| Off | The switch |

### Sign in

![Signing in to Codex and to Claude](accounts/sign-in.png)

*Added: the steps open below the row after you press **Sign in**.*

![Signing in to Antigravity](accounts/sign-in-antigravity.png)

*Antigravity uses your Google account.*

| Company | What you do |
| --- | --- |
| Codex | Nightdokk shows a short code. You open the page of OpenAI and type the code there |
| Claude | You open the page of Claude and sign in. It shows a code, and you paste it into Nightdokk |
| Antigravity | You open the page of Google and choose your account. Then you paste the code, or the whole address of the last page |

Then the work that waited goes on. You type your password only on the page of the company.

If the code is too old or wrong, the row says so and offers **Try again**.

### Sign in from another device

![Signing in to Claude on a phone](accounts/sign-in-phone.png)

*The same steps on a phone.*

It works the same on a tablet or a phone. The page of the company opens there, and the code goes to the computer where Nightdokk runs. You can also copy the link and open it on a third device.

The sign-in counts for the computer where the agents work, not for the device in your hand.

### Sign out

**Sign out** asks first when agents work with this account, and says how many. They stop and wait.

### When you switch one off

![Codex is switched off](accounts/off.png)

*Changed: the row is pale and says **Off**.*

It is off at once, without a question, because you can switch it on again.

- Agents that work now finish their step.
- Everything else goes to another model, as when a limit ends.
- Its models stay in the profiles, marked **Off**. Switched on again, they work as before.
- At least one company stays on.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The subscription has ended, but the switch is still on | Other companies take the work. Home says that Codex is signed out, and offers **Switch off** |
| Only one company is left, and it reviews its own work | It is always another agent. The run shows that both are the same AI |

## Limitations

- One account for each company. Two accounts of the same company come later.
- All projects use the same accounts.
- The companies decide these steps. If one changes them, Nightdokk must follow.
