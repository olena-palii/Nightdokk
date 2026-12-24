# Projects

Nightdokk is the home repository: it keeps the skills, agent settings, and rules, and its agents work on any project. Each project is a clone in `projects/`, which git ignores because each clone syncs with its own remote. Each project has a config in `projects-configs/`, which is tracked. Nightdokk has a config there too, [`nightdokk.yml`](../projects-configs/nightdokk.yml), although it lives at the repository root.

## Adding a project

1. **Clone it** into `projects/`, under the name the project will have in Nightdokk:

   ```sh
   git clone git@github.com:you/my-api.git projects/my-api
   ```

2. **Write its config** in `projects-configs/my-api.yml`:

   ```yaml
   name: my-api
   key: MA
   remote: git@github.com:you/my-api.git
   folder: projects/my-api
   labels:
     areas:
       backend:
         - src/**
       data:
         - migrations/**
       infra:
         - Dockerfile
         - .github/**
       docs:
         - "*.md"
         - docs/**
     features:
       - src/features/{feature}/**
     shared:
       - common
     size_ignores:
       - poetry.lock
   ```

3. **Give it one check command**, such as `npm run check` or `make check`, that runs every linter and test, and name it in the project's own `AGENTS.md`. An agent runs it before it finishes, the same way Nightdokk's agents run `npm run check`.

4. **Put each feature in its own folder**, as Nightdokk does in `frontend/src/features/`. The folder name becomes the feature's label, so write it in lower case with dashes, like `week-bars`. Python names cannot hold `-`, so a Python feature folder uses `_` instead, like `week_bars`, and gets the same label. Code that several features share gets a folder of its own, listed in `shared`.

5. **Run `npm run check:projects`** from the Nightdokk root, and commit the config.

## Config format

| Key | Meaning |
|---|---|
| `name` | The project's name, in lower case with dashes |
| `key` | 2 to 5 upper-case Latin letters, unique across configs, like `ND` for Nightdokk. Boards, stories, and tasks are numbered with it, like `ND-123` |
| `remote` | Its git remote |
| `folder` | `projects/<name>`, or `.` for Nightdokk |
| `labels.areas` | Each [area](#areas) and the path patterns of its files |
| `labels.features` | Path patterns with one `{feature}` folder. The folder's name becomes `feature/<name>`, with `_` read as `-` |
| `labels.shared` | Feature folders that are not features, by label value, like `week-bars` |
| `labels.size_ignores` | Path patterns of files that do not count towards the size, like lock files and generated files |

Every group in `labels` is optional: leave out the ones the project has no use for, such as `ui` for an API. Patterns are relative to the project folder: `*` matches within one folder, `**` matches any number of folders, and `**/package-lock.json` matches the file in any folder. In a `[...]` list YAML needs quotes around a pattern that starts with `*` or holds `{feature}`.

Languages and size limits are not in the config: they are the same for every project.

## Pull request titles

In every project, Nightdokk writes pull request titles in [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): summary`, such as `feat(boards): add item keys`. A ticket key is not part of the title: the ticket is linked to the run.

## Labels

A pull request gets labels written as `group/value` in lower case, like `area/ui`, `feature/boards`, `lang/python`, or `size/m`. They are computed from the changed files and the project's config, never typed by hand. A change across more than 5 features gets one label, `feature/cross-cutting`, in place of a label for each. Which agents worked on a run is stored with the run, not in labels.

| Group | Colour | Comes from |
|---|---|---|
| `area` | blue `#1d76db` | Every area with a pattern that matches a changed path. A renamed file counts at its old and its new path |
| `feature` | green `#0e8a16` | Every feature folder with a changed file, except those in `shared` |
| `lang` | purple `#5319e7` | The extensions of the changed files, see [languages](#languages) |
| `size` | yellow `#fbca04` | Lines added plus deleted, without `size_ignores`, see [sizes](#sizes) |

The groups, colours, and descriptions, the languages, and the sizes are defined once in `backend/src/repo_checks/labels.py`. On GitHub, the [labels workflow](./development.md#pull-request-labels) adds them to each pull request, creates the labels it is missing, and removes labels of these four groups that no longer apply. Any other label stays.

### Areas

Areas are shared by all projects, whatever their language:

| Area | Files |
|---|---|
| `ui` | What the user sees: pages, components, styles |
| `backend` | Servers, APIs, and business logic |
| `data` | Database schemas, migrations, and storage |
| `infra` | Containers, CI, build and run scripts, configs |
| `docs` | Documentation |

A file may belong to more than one area. The list is fixed in `backend/src/repo_checks/project_config.py`.

### Languages

Only programming languages get a label. Markdown, YAML, JSON, and other data files get none.

| Label | Extensions |
|---|---|
| `lang/python` | `.py` |
| `lang/typescript` | `.ts`, `.tsx` |
| `lang/javascript` | `.js`, `.jsx`, `.mjs`, `.cjs` |
| `lang/sql` | `.sql` |
| `lang/shell` | `.sh`, `.bash` |
| `lang/css` | `.css` |

### Sizes

| Label | Lines added plus deleted |
|---|---|
| `size/xs` | under 10 |
| `size/s` | 10 to 99 |
| `size/m` | 100 to 299 |
| `size/l` | 300 to 699 |
| `size/xl` | 700 or more |

## What `npm run check:projects` checks

`npm run check` runs it, and so does CI. It fails on:

- an unknown key or area, or a pattern that is not a relative path;
- a project or feature name that does not make a `group/value` label in lower case;
- a missing key, or one that is not 2 to 5 upper-case Latin letters;
- two configs with the same name, key, or folder;
- a pattern that matches no file, in a project whose folder exists;
- a name in `shared` that is not a feature folder;
- a folder in Nightdokk's `frontend/src/features/` or `backend/src/nightdokk/features/` that is neither a feature nor in `shared`;
- a folder in `projects/` without a config.

In CI `projects/` is empty, so only the format of the other projects is checked. Nightdokk's patterns are always checked against its own files.

## Lessons

Problems seen in projects, so that new ones avoid them.
