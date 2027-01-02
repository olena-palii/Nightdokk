import { withMember } from './lists';

export interface ProfileMarks {
  default: string;
  projectDefaults: Readonly<Record<string, string>>;
  projects: Readonly<Record<string, readonly string[]>>;
  deprecated: readonly string[];
}

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

export function projectsOf(marks: ProfileMarks, name: string): readonly string[] | undefined {
  return own(marks.projects, name);
}

export function canUse(marks: ProfileMarks, name: string, projectId: string): boolean {
  return projectsOf(marks, name)?.includes(projectId) ?? true;
}

export function ownDefault(marks: ProfileMarks, projectId: string): string | undefined {
  return own(marks.projectDefaults, projectId);
}

export function defaultFor(marks: ProfileMarks, projectId: string): string {
  return ownDefault(marks, projectId) ?? marks.default;
}

export function defaultProjects(marks: ProfileMarks, name: string): string[] {
  return Object.keys(marks.projectDefaults).filter((id) => marks.projectDefaults[id] === name);
}

export function offeredProfiles(names: readonly string[], marks: ProfileMarks, projectId: string): string[] {
  const first = defaultFor(marks, projectId);
  const others = names.filter((name) => name !== first && !marks.deprecated.includes(name) && canUse(marks, name, projectId));
  return [first, ...others];
}

export function forgetProjects(marks: ProfileMarks, existing: readonly string[]): ProfileMarks {
  return {
    ...marks,
    projectDefaults: Object.fromEntries(Object.entries(marks.projectDefaults).filter(([id]) => existing.includes(id))),
    projects: Object.fromEntries(Object.entries(marks.projects).map(([name, ids]) => [name, ids.filter((id) => existing.includes(id))])),
  };
}

const unique = (list: readonly string[]) => new Set(list).size === list.length;

export function validMarks(names: readonly string[], marks: ProfileMarks): boolean {
  const usable = (name: string) => names.includes(name) && !marks.deprecated.includes(name);
  return (
    usable(marks.default) &&
    projectsOf(marks, marks.default) === undefined &&
    unique(marks.deprecated) &&
    marks.deprecated.every((name) => names.includes(name)) &&
    Object.entries(marks.projectDefaults).every(([id, name]) => usable(name) && canUse(marks, name, id)) &&
    Object.entries(marks.projects).every(([name, ids]) => names.includes(name) && unique(ids))
  );
}

const isLive = (names: readonly string[], marks: ProfileMarks, name: string) => names.includes(name) && !marks.deprecated.includes(name);

export function canBeGeneralDefault(names: readonly string[], marks: ProfileMarks, name: string): boolean {
  return isLive(names, marks, name) && marks.default !== name && projectsOf(marks, name) === undefined;
}

export function canDeprecate(names: readonly string[], marks: ProfileMarks, name: string): boolean {
  return isLive(names, marks, name) && marks.default !== name && defaultProjects(marks, name).length === 0;
}

export function setDefault(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!canBeGeneralDefault(names, marks, name)) throw new Error(`Profile ${name} cannot become the general default`);
  return { ...marks, default: name };
}

export function setProjectDefault(names: readonly string[], marks: ProfileMarks, projectId: string, name: string): ProfileMarks {
  if (!isLive(names, marks, name) || !canUse(marks, name, projectId)) {
    throw new Error(`Profile ${name} cannot become the default of ${projectId}`);
  }
  return { ...marks, projectDefaults: { ...marks.projectDefaults, [projectId]: name } };
}

export function removeProjectDefault(marks: ProfileMarks, projectId: string): ProfileMarks {
  return { ...marks, projectDefaults: Object.fromEntries(Object.entries(marks.projectDefaults).filter(([id]) => id !== projectId)) };
}

function limitTo(marks: ProfileMarks, name: string, ids: readonly string[]): ProfileMarks {
  const others = Object.fromEntries(Object.entries(marks.projects).filter(([other]) => other !== name));
  const projects = ids.length > 0 ? { ...others, [name]: ids } : others;
  const kept = Object.entries(marks.projectDefaults).filter(([id, chosen]) => chosen !== name || ids.length === 0 || ids.includes(id));
  return { ...marks, projects, projectDefaults: Object.fromEntries(kept) };
}

export function allowAllProjects(marks: ProfileMarks, name: string): ProfileMarks {
  return limitTo(marks, name, []);
}

export function toggleProject(names: readonly string[], marks: ProfileMarks, name: string, projectId: string): ProfileMarks {
  if (!isLive(names, marks, name) || marks.default === name) throw new Error(`Profile ${name} is for all projects`);
  const chosen = projectsOf(marks, name) ?? [];
  return limitTo(marks, name, withMember(chosen, projectId, !chosen.includes(projectId)));
}

export function deprecate(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!canDeprecate(names, marks, name)) throw new Error(`Profile ${name} cannot be deprecated`);
  return { ...marks, deprecated: [...marks.deprecated, name] };
}

export function restore(marks: ProfileMarks, name: string): ProfileMarks {
  return { ...marks, deprecated: marks.deprecated.filter((item) => item !== name) };
}
