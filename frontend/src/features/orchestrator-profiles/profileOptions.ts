import { defaultProjects } from '@/domain/profileMarks';
import type { ProfilesStore } from '@/store/profiles';
import type { SelectOption } from '@/ui';

export function offeredOptions(profiles: ProfilesStore, projectId: string, projectName: string): SelectOption<string>[] {
  const chosen = profiles.defaultFor(projectId).name;
  return profiles
    .offeredFor(projectId)
    .map(({ name }) => ({ value: name, label: name, tag: name === chosen ? `Default for ${projectName}` : undefined }));
}

function markTag(marks: ProfilesStore['marks'], name: string): string | undefined {
  if (marks.deprecated.includes(name)) return 'Deprecated';
  if (name === marks.default) return 'General default';
  const count = defaultProjects(marks, name).length;
  return count > 0 ? `Default for ${String(count)} ${count === 1 ? 'project' : 'projects'}` : undefined;
}

export function allProfileOptions(profiles: ProfilesStore): SelectOption<string>[] {
  const { draft, marks, savedNames } = profiles;
  const deprecated = (name: string) => marks.deprecated.includes(name);
  const ordered = [
    marks.default,
    ...savedNames.filter((name) => name !== marks.default && !deprecated(name)),
    ...savedNames.filter(deprecated),
  ];
  return [
    ...(draft ? [{ value: draft.profile.name, label: draft.base.name, tag: 'Unsaved edits' }] : []),
    ...ordered.map((name) => ({ value: name, label: name, tag: markTag(marks, name) })),
  ];
}
