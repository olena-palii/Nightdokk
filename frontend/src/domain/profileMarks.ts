export interface ProfileMarks {
  preferred: string | null;
  deprecated: readonly string[];
}

export function offeredProfiles(names: readonly string[], marks: ProfileMarks): string[] {
  const offered = names.filter((name) => !marks.deprecated.includes(name));
  return marks.preferred === null ? offered : [marks.preferred, ...offered.filter((name) => name !== marks.preferred)];
}

export function validMarks(names: readonly string[], marks: ProfileMarks): boolean {
  const known = marks.deprecated.every((name) => names.includes(name));
  const unique = new Set(marks.deprecated).size === marks.deprecated.length;
  const preferredOffered = marks.preferred === null || (names.includes(marks.preferred) && !marks.deprecated.includes(marks.preferred));
  return known && unique && preferredOffered && marks.deprecated.length < names.length;
}

export function canPrefer(names: readonly string[], marks: ProfileMarks, name: string): boolean {
  return names.includes(name) && !marks.deprecated.includes(name) && marks.preferred !== name;
}

export function canDeprecate(names: readonly string[], marks: ProfileMarks, name: string): boolean {
  return names.includes(name) && !marks.deprecated.includes(name) && offeredProfiles(names, marks).length > 1;
}

export function prefer(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!canPrefer(names, marks, name)) throw new Error(`Profile ${name} cannot be preferred`);
  return { ...marks, preferred: name };
}

export function unprefer(marks: ProfileMarks): ProfileMarks {
  return { ...marks, preferred: null };
}

export function deprecate(names: readonly string[], marks: ProfileMarks, name: string): ProfileMarks {
  if (!canDeprecate(names, marks, name)) throw new Error(`Profile ${name} cannot be deprecated`);
  return { preferred: marks.preferred === name ? null : marks.preferred, deprecated: [...marks.deprecated, name] };
}

export function restore(marks: ProfileMarks, name: string): ProfileMarks {
  return { ...marks, deprecated: marks.deprecated.filter((item) => item !== name) };
}
