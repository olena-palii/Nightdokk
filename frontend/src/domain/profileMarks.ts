export interface ProfileMarks {
  default: string;
  deprecated: readonly string[];
}

export function offeredProfiles(names: readonly string[], marks: ProfileMarks): string[] {
  return [marks.default, ...names.filter((name) => name !== marks.default && !marks.deprecated.includes(name))];
}

export function validMarks(names: readonly string[], marks: ProfileMarks): boolean {
  const known = [marks.default, ...marks.deprecated].every((name) => names.includes(name));
  const unique = new Set(marks.deprecated).size === marks.deprecated.length;
  return known && unique && !marks.deprecated.includes(marks.default);
}

export function hasNoMark(names: readonly string[], marks: ProfileMarks, name: string): boolean {
  return names.includes(name) && marks.default !== name && !marks.deprecated.includes(name);
}

export function setDefault(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!hasNoMark(names, marks, name)) throw new Error(`Profile ${name} cannot become the default`);
  return { ...marks, default: name };
}

export function deprecate(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!hasNoMark(names, marks, name)) throw new Error(`Profile ${name} cannot be deprecated`);
  return { ...marks, deprecated: [...marks.deprecated, name] };
}

export function restore(marks: ProfileMarks, name: string): ProfileMarks {
  return { ...marks, deprecated: marks.deprecated.filter((item) => item !== name) };
}
