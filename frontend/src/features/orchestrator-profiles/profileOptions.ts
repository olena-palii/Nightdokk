import type { ProfilesStore } from '@/store/profiles';
import type { SelectOption } from '@/ui';

export function offeredOptions({ marks, offered }: Pick<ProfilesStore, 'marks' | 'offered'>): SelectOption<string>[] {
  return offered.map(({ name }) => ({ value: name, label: name, tag: name === marks.default ? 'Default' : undefined }));
}

export function allProfileOptions(profiles: ProfilesStore): SelectOption<string>[] {
  const { draft, marks, savedNames } = profiles;
  return [
    ...(draft ? [{ value: draft.profile.name, label: draft.base.name, tag: 'Unsaved edits' }] : []),
    ...offeredOptions(profiles),
    ...savedNames.filter((name) => marks.deprecated.includes(name)).map((name) => ({ value: name, label: name, tag: 'Deprecated' })),
  ];
}
