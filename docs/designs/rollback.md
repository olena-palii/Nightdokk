# Rollback of an update

Status: approved on 2027-01-01. The block and its warnings are built in the prototype, not in the product (`version-rollback` in the [roadmap](../roadmap.md)). The command `npm run rollback` does not exist yet.

## Goal

If a new version of Nightdokk works badly, you return to the version before with one press. No agent is needed.

## Why

An update brings many changes at once. Today Nightdokk goes back by itself only when the new version does not start. If it starts and works badly, nothing helps you.

## Words

- **Update:** installs all new changes of Nightdokk at once.
- **Rollback:** returns to the version that ran before the last update.

## Design

### The block Rollback

![Settings, Update, with the block Rollback under it](rollback/update.png)

*Added: the block **Rollback** under **Update**.*

- It lists the changes that go away, and says what the rollback touches.
- **Open Project history** leads to the page where you take out only one change.
- It needs no internet, and agents that work go on.
- You can go back one version, not further.
- If the page does not open, `npm run rollback` in the terminal does the same.

### What it warns about

The warning stands above the button, in bold, as in **Update**.

| The last update | What the block says |
| --- | --- |
| Left the database as it was | No warning |
| Added something to the database | What is hidden until you update again |
| Needs a step at the computer to go back | Which step |
| Cannot be taken back | Why. The button is off |

You see the last two **before** the update too, so that you can choose a better moment.

### The database

The database itself is not rolled back, so nothing you saved is lost. The version before simply does not look at what is new.

For this, updates follow one rule: something old is removed only when the version before no longer needs it. A test checks every change of the database for this.

### After a rollback

The bad change is still in the project, so an update would bring it back. **Update** says so until the bad change is repaired. A newer version alone does not remove the notice.

So take out the bad change in Project history. Or tell the lead what was broken, and its agents repair it.

## Risks

| What may happen | What we do about it |
| --- | --- |
| The version before is broken too | A repaired update helps. The last resort is a backup, which loses newer work |
