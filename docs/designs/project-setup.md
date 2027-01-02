# Setup of a project

Status: approved on 2027-01-02. Built in the prototype, not yet in the product (`lead-setup` in the [roadmap](../roadmap.md)). It replaces the pages Lead setup and Manager setup, the profiles of leads and managers, and the three settings for who decides.

## Goal

You set up the lead and the managers of a project on one page, and say once who decides.

## Why

Today the lead has profiles, and the managers have others. Who decides is set in three places. A project has only one lead, so a profile with its own name brings nothing.

## Words

- **Lead:** the agent that you talk with about a whole project.
- **Manager:** the agent that leads the tasks of one board.
- **Helper agent:** does one job for the lead or a manager, and reports back.
- **Skill:** instructions that an agent reads for one kind of work.

## Design

### One page for a project

![The page Project setup](project-setup/page.png)

*Changed: **Project setup** replaces Lead setup and Manager setup. The button **Setup** on Home opens it.*

Each project has its own setup, without profiles and their names. A change counts at once, and only for this project.

The models stay in Settings, on the tab **Models**. Runs keep their profiles, because one project needs different ones, such as for a small fix and for a large feature.

### What differs between projects

Every lead works in the same way: it writes designs, plans, starts runs and keeps notes. This is part of Nightdokk. The setup adds what is special:

| Project | Its skills | Its helper agents |
| --- | --- | --- |
| Code | Search in the code | Bug investigator, Researcher |
| Game | Game design, balance | Picture maker, Play tester |
| Video | Script, editing | Picture maker, Researcher |

The names are examples. The page shows only the skills that you chose, and **+** adds one from Agents & Skills.

### Who decides

![The setting Who decides](project-setup/who-decides.png)

*Changed: one setting for the project instead of three.*

It counts for designs, finished runs and rollbacks.

| Position | What it means |
| --- | --- |
| Always you | Everything waits for you |
| Auto | The lead and the managers decide, and leave you what is doubtful |
| Always the agents | The lead and the managers decide everything |

A new project starts with **Auto**. You can decide anything that waits yourself, in every position.

### What Auto leaves to you

- It cannot be undone, or data may be lost.
- It is about security or money.
- You did not ask for it, and it changes what you see or can do.
- Something you asked for is missing or was not checked.
- The agents are not sure, or do not agree.

They say why they ask. All else they decide and write down, and you can still object later.

### A new project

![A new project that starts like another one](project-setup/new.png)

*Added: **Start like**.*

A new project takes a copy of the setup of the project that you choose, or the standard one of Nightdokk. From then on both change apart from each other.

## Risks

| What may happen | What we do about it |
| --- | --- |
| You want the same change in five projects | You make it five times. If this happens often, we add a button for it |
| One board needs stricter decisions than the others | You tell its manager, and it leaves those runs to you |

## Limitations

- All managers of a project share their skills and effort.
- The managers of the pages Notes, Prevention and Experiments come later.
