import { useState, type ReactNode } from 'react';
import { canUse, defaultProjects, ownDefault, projectsOf, toggleProject } from '@/domain/profileMarks';
import type { PrototypeProject } from '@/domain/types';
import { useProfilesStore, type ProfilesStore } from '@/store/profiles';
import { useProjectsStore } from '@/store/projects';
import { Chip } from '@/ui';

const listed = new Intl.ListFormat('en');

const namesOf = (projects: readonly PrototypeProject[]) => listed.format(projects.map((project) => project.name));

function ChipRow({ title, note, news, children }: { title: string; note: string | null; news?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-2 border-t border-divider pt-3">
      <h3 className="text-style-subheading">{title}</h3>
      {children ? (
        <div role="group" aria-label={title} className="flex flex-wrap gap-2">
          {children}
        </div>
      ) : null}
      {note ? <p className="text-style-caption">{note}</p> : null}
      {news ? (
        <p role="status" className="text-style-caption text-attention-text">
          {news}
        </p>
      ) : null}
    </div>
  );
}

function limitNote(chosen: readonly string[] | undefined): string | null {
  if (!chosen) return null;
  return chosen.length > 0 ? 'Only these projects offer this profile.' : 'No project can use it now.';
}

function lostNote({ marks, current }: ProfilesStore, lost: readonly PrototypeProject[]): string | null {
  const still = lost.filter((project) => ownDefault(marks, project.id) !== current.name);
  if (still.length === 0) return null;
  return `${namesOf(still)} no longer ${still.length === 1 ? 'starts' : 'start'} with ${current.name} by default.`;
}

function useToggleProject(profiles: ProfilesStore, projects: readonly PrototypeProject[]) {
  const [lost, setLost] = useState<readonly PrototypeProject[]>([]);
  const { marks, savedNames, current } = profiles;
  const toggle = (projectId: string) => {
    const kept = defaultProjects(toggleProject(savedNames, marks, current.name, projectId), current.name);
    const held = defaultProjects(marks, current.name);
    setLost(projects.filter((project) => held.includes(project.id) && !kept.includes(project.id)));
    profiles.toggleProject(current.name, projectId);
  };
  return { toggle, news: lostNote(profiles, lost) };
}

function UsableBy({ profiles, projects }: { profiles: ProfilesStore; projects: readonly PrototypeProject[] }) {
  const { name } = profiles.current;
  const chosen = projectsOf(profiles.marks, name);
  const { toggle, news } = useToggleProject(profiles, projects);
  if (profiles.marks.default === name) {
    return (
      <ChipRow title="Projects that can use it" note="All of them, because it is the general default.">
        {null}
      </ChipRow>
    );
  }
  return (
    <ChipRow title="Projects that can use it" note={limitNote(chosen)} news={news}>
      <Chip selected={!chosen} onClick={() => profiles.allowAllProjects(name)}>
        All projects
      </Chip>
      {projects.map((project) => (
        <Chip key={project.id} selected={chosen?.includes(project.id) ?? false} onClick={() => toggle(project.id)}>
          {project.name}
        </Chip>
      ))}
    </ChipRow>
  );
}

function defaultNote({ marks, current }: ProfilesStore, usable: readonly PrototypeProject[]): string | null {
  if (marks.default === current.name) {
    return 'Every project without a default of its own starts with it. To change this, choose General default on another profile.';
  }
  if (!projectsOf(marks, current.name)) return null;
  const others = usable.filter((project) => ownDefault(marks, project.id) === undefined);
  if (others.length === 0) return null;
  return `${namesOf(others)} ${others.length === 1 ? 'starts' : 'start'} with ${marks.default}, the general default.`;
}

function DefaultFor({ profiles, projects }: { profiles: ProfilesStore; projects: readonly PrototypeProject[] }) {
  const { marks, current } = profiles;
  const { name } = current;
  const usable = projects.filter((project) => canUse(marks, name, project.id));
  const general = marks.default === name;
  return (
    <ChipRow title="Default for" note={defaultNote(profiles, usable)}>
      {projectsOf(marks, name) ? null : (
        <Chip selected={general} onClick={() => (general ? undefined : profiles.setDefault(name))}>
          General default
        </Chip>
      )}
      {usable.map((project) => {
        const chosen = ownDefault(marks, project.id) === name;
        return (
          <Chip
            key={project.id}
            selected={chosen}
            onClick={() => (chosen ? profiles.removeProjectDefault(project.id) : profiles.setProjectDefault(project.id, name))}>
            {project.name}
          </Chip>
        );
      })}
    </ChipRow>
  );
}

export function DefaultOfNote() {
  const { marks, current } = useProfilesStore();
  const { projects } = useProjectsStore();
  const ids = defaultProjects(marks, current.name);
  const of = projects.filter((project) => ids.includes(project.id));
  if (marks.default === current.name || of.length === 0) return null;
  return (
    <p className="text-style-caption">
      {current.name} is the default for {namesOf(of)}. To deprecate it, first choose another default there.
    </p>
  );
}

export function ProfileProjects() {
  const profiles = useProfilesStore();
  const { projects } = useProjectsStore();
  const { current, draft, marks } = profiles;
  if (marks.deprecated.includes(current.name) || (draft && current === draft.profile)) return null;
  return (
    <>
      <UsableBy key={current.name} profiles={profiles} projects={projects} />
      <DefaultFor profiles={profiles} projects={projects} />
    </>
  );
}
