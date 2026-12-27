import { patchById } from '@/domain/lists';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { ThemePaletteId } from '@/styles/theme';
import { INITIAL_ISSUES } from '@/mocks/issues';
import { INITIAL_BOARDS, INITIAL_PROJECTS, INITIAL_STORIES, INITIAL_TASKS } from '@/mocks/mockData';
import { CLONE_DELAY_MS, mockCloneResult } from '@/mocks/cloneRemote';
import { projectPath, type NewProjectInput, type ProjectClone } from '@/domain/newProject';
import { keySequences, takeKey } from '@/domain/keys';
import type { ProjectIcon, PrototypeProject } from '@/domain/types';
import type { ProjectsStore } from '@/store/projects';
import type { Setter } from './setter';

type Sequences = ReturnType<typeof keySequences>;

interface CloneTargets {
  initialProjectClones: ProjectClone[];
  sequences: RefObject<Sequences>;
  setProjects: Setter<PrototypeProject[]>;
  setSelectedProjectIds: Setter<string[]>;
}

function useProjectClones({ initialProjectClones, sequences, setProjects, setSelectedProjectIds }: CloneTargets) {
  const [projectClones, setProjectClones] = useState<ProjectClone[]>(initialProjectClones);
  const cloneTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    const timers = cloneTimers.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
    };
  }, []);

  const cloneProject = useCallback(
    (input: NewProjectInput) => {
      const clone: ProjectClone = { ...input, state: { status: 'cloning' } };
      setProjectClones((previous) =>
        previous.some((entry) => entry.folder === input.folder)
          ? previous.map((entry) => (entry.folder === input.folder ? clone : entry))
          : [...previous, clone],
      );
      clearTimeout(cloneTimers.current.get(input.folder));
      cloneTimers.current.set(
        input.folder,
        setTimeout(() => {
          cloneTimers.current.delete(input.folder);
          const state = mockCloneResult(input.remote);
          setProjectClones((previous) => previous.map((entry) => (entry.folder === input.folder ? { ...entry, state } : entry)));
          if (state.status !== 'ready') return;
          sequences.current = { ...sequences.current, [input.key]: 1 };
          setProjects((previous) => [
            ...previous,
            {
              id: input.folder,
              name: input.folder,
              key: input.key,
              repoPath: projectPath(input.folder),
              worktreesRoot: `~/Projects/worktrees/${input.folder}`,
              vaultFolder: `Projects/${input.folder}`,
              icon: 'Folder',
              paletteId: input.paletteId,
            },
          ]);
          setSelectedProjectIds((previous) => (previous.length === 1 ? previous : [...previous, input.folder]));
        }, CLONE_DELAY_MS),
      );
    },
    [sequences, setProjects, setSelectedProjectIds],
  );

  const removeProjectClone = useCallback((folder: string) => {
    clearTimeout(cloneTimers.current.get(folder));
    cloneTimers.current.delete(folder);
    setProjectClones((previous) => previous.filter((entry) => entry.folder !== folder));
  }, []);

  return { projectClones, cloneProject, removeProjectClone };
}

export function useMockProjects(initialProjectClones: ProjectClone[]) {
  const [projects, setProjects] = useState<PrototypeProject[]>(INITIAL_PROJECTS);
  const [selectedProjectIds, setSelectedProjectIds] = useState<string[]>(() => INITIAL_PROJECTS.map((project) => project.id));
  const sequences = useRef(
    keySequences([...INITIAL_BOARDS, ...INITIAL_STORIES, ...INITIAL_TASKS, ...INITIAL_ISSUES].map((item) => item.key)),
  );
  const nextKey = useCallback(
    (projectId: string): string => {
      const project = projects.find((item) => item.id === projectId);
      if (!project) throw new Error(`Unknown project ${projectId}`);
      const [key, next] = takeKey(sequences.current, project.key);
      sequences.current = next;
      return key;
    },
    [projects],
  );

  const selectAllProjects = useCallback(() => setSelectedProjectIds(projects.map((project) => project.id)), [projects]);

  const selectOnlyProject = useCallback((id: string) => setSelectedProjectIds([id]), []);

  const isProjectVisible = useCallback(
    (projectId: string | null) => {
      if (projectId === null) return true;
      return selectedProjectIds.includes(projectId);
    },
    [selectedProjectIds],
  );

  const setProjectIcon = useCallback(
    (projectId: string, icon: ProjectIcon) => setProjects((previous) => patchById(previous, projectId, { icon })),
    [],
  );

  const setProjectPalette = useCallback(
    (projectId: string, paletteId: ThemePaletteId | null) => setProjects((previous) => patchById(previous, projectId, { paletteId })),
    [],
  );

  const { projectClones, cloneProject, removeProjectClone } = useProjectClones({
    initialProjectClones,
    sequences,
    setProjects,
    setSelectedProjectIds,
  });

  const store = useMemo<ProjectsStore>(
    () => ({
      projects,
      selectedProjectIds,
      selectAllProjects,
      selectOnlyProject,
      isProjectVisible,
      projectClones,
      cloneProject,
      removeProjectClone,
      setProjectIcon,
      setProjectPalette,
    }),
    [
      projects,
      selectedProjectIds,
      selectAllProjects,
      selectOnlyProject,
      isProjectVisible,
      projectClones,
      cloneProject,
      removeProjectClone,
      setProjectIcon,
      setProjectPalette,
    ],
  );
  return { store, nextKey };
}
