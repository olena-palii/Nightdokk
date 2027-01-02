import fc from 'fast-check';
import { expect, it } from 'vitest';
import {
  allowAllProjects,
  canBeGeneralDefault,
  canDeprecate,
  canUse,
  defaultFor,
  deprecate,
  offeredProfiles,
  removeProjectDefault,
  restore,
  setDefault,
  setProjectDefault,
  toggleProject,
  validMarks,
  type ProfileMarks,
} from './profileMarks';

const PROJECTS = ['miner', 'farm'];
const KINDS = ['general', 'projectDefault', 'noProjectDefault', 'toggle', 'allProjects', 'deprecate', 'restore'] as const;
const action = fc.record({ kind: fc.constantFrom(...KINDS), at: fc.nat(), project: fc.constantFrom(...PROJECTS) });

interface Step {
  kind: (typeof KINDS)[number];
  at: number;
  project: string;
}

type Change = (names: readonly string[], marks: ProfileMarks, name: string, project: string) => ProfileMarks;

const isLive = (marks: ProfileMarks, name: string) => !marks.deprecated.includes(name);

const CHANGES: Record<Step['kind'], Change> = {
  general: (names, marks, name) => (canBeGeneralDefault(names, marks, name) ? setDefault(names, marks, name) : marks),
  projectDefault: (names, marks, name, project) =>
    isLive(marks, name) && canUse(marks, name, project) ? setProjectDefault(names, marks, project, name) : marks,
  noProjectDefault: (_names, marks, _name, project) => removeProjectDefault(marks, project),
  toggle: (names, marks, name, project) =>
    isLive(marks, name) && marks.default !== name ? toggleProject(names, marks, name, project) : marks,
  allProjects: (_names, marks, name) => allowAllProjects(marks, name),
  deprecate: (names, marks, name) => (canDeprecate(names, marks, name) ? deprecate(names, marks, name) : marks),
  restore: (_names, marks, name) => restore(marks, name),
};

function apply(names: readonly string[], marks: ProfileMarks, { kind, at, project }: Step): ProfileMarks {
  return CHANGES[kind](names, marks, names[at % names.length] ?? '', project);
}

it('always starts a project with a profile it can use, after any sequence of allowed changes', () => {
  fc.assert(
    fc.property(
      fc.uniqueArray(fc.stringMatching(/^[a-z]{1,8}$/), { minLength: 1, maxLength: 6 }),
      fc.array(action, { maxLength: 30 }),
      (names, steps) => {
        let marks: ProfileMarks = { default: names[0] ?? '', projectDefaults: {}, projects: {}, deprecated: [] };
        for (const step of steps) {
          marks = apply(names, marks, step);
          expect(validMarks(names, marks)).toBe(true);
          for (const project of PROJECTS) {
            const offered = offeredProfiles(names, marks, project);
            expect(offered[0]).toBe(defaultFor(marks, project));
            expect(offered.every((name) => canUse(marks, name, project) && !marks.deprecated.includes(name))).toBe(true);
            expect(new Set(offered).size).toBe(offered.length);
          }
        }
      },
    ),
  );
});
