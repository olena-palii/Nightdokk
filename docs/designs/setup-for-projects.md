# A setup for each project

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`orchestrator-profiles` in the [roadmap](../roadmap.md)).

## Goal

Each project can have its own default setup for runs, and you see which projects a setup is for.

## Why

Another project can need completely different rules, such as other review steps for a game. Today one setup is the default for everything.

## Words

- **Profile:** a saved setup of a run: its run agent and review steps.
- **Default:** the profile that a run gets when nobody chooses another one.
- **General default:** the default of every project without one of its own.

## Design

### Projects of a profile

![A profile for two projects in Agent setup](setup-for-projects/setup.png)

_Added: **Projects that can use it** and **Default for**. They replace the button **Set as default**._

Here the profile Game is made for two games, and Space Miner always starts with it.

- A new profile starts with **All projects**.
- A press counts at once, for runs that start from then on.

On a phone the buttons stand in several rows.

### The default of a project

Each project has exactly one default.

- If you choose Game for Space Miner, the earlier default of Space Miner is replaced.
- If you take it away, Space Miner starts with the general default again.
- You can move the general default to another profile, but not remove it.

A new project starts with the general default.

### When a run starts

![Create new with the default of the project](setup-for-projects/create.png)

_Changed: **Profile** follows the project that you choose. Create new always starts a run._

- The list shows only the profiles that this project can use.
- The lead, the managers and the boards take the default of their project too.
- A manager can still choose another profile, but only one of that project.

### When a profile goes away

A profile that is the default of a project cannot be deprecated. The page names these projects, and you first choose another default for them.

If you take a project out of a profile, its runs that already started keep their setup.

## Risks

| What may happen                                                 | What we do about it                                                  |
| --------------------------------------------------------------- | -------------------------------------------------------------------- |
| You improve one profile and forget its copy for another project | Nothing for now. Use a copy only when the rules are really different |
| You do not know why a run has other rules                       | The run shows its profile, as today                                  |

## Limitations

- A profile does not copy changes from another one.
- The checks of a project are not part of a profile.
- The lead and the managers have no profiles. Each project sets them up ([Setup of a project](project-setup.md)).
