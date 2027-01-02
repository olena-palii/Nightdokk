import { canBeGeneralDefault, canUse, defaultFor, ownDefault, projectsOf } from '@/domain/profileMarks';
import type { ProfilesStore } from '@/store/profiles';

export function winnerAction(
  { marks, savedNames, setDefault, setProjectDefault }: ProfilesStore,
  name: string,
  project: { id: string; name: string },
): { label: string; apply?: () => void } {
  if (marks.deprecated.includes(name)) return { label: `${name} is deprecated` };
  const onlyThisProject = ownDefault(marks, project.id) !== undefined || projectsOf(marks, name) !== undefined;
  const suffix = onlyThisProject ? ` for ${project.name}` : '';
  if (name === defaultFor(marks, project.id)) return { label: `${name} is the default profile${suffix}` };
  const allowed = onlyThisProject ? canUse(marks, name, project.id) : canBeGeneralDefault(savedNames, marks, name);
  if (!allowed) return { label: `${project.name} cannot use ${name}` };
  const apply = onlyThisProject ? () => setProjectDefault(project.id, name) : () => setDefault(name);
  return { label: `Set ${name} as default${suffix}`, apply };
}
