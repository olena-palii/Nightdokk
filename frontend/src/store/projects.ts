import type { NewProjectInput, ProjectClone } from '@/domain/newProject';
import type { ProjectIcon, PrototypeProject } from '@/domain/types';
import type { ThemePaletteId } from '@/styles/theme';
import { createSlice } from './createSlice';

export interface ProjectsStore {
  projects: PrototypeProject[];
  selectedProjectIds: string[];
  selectAllProjects: () => void;
  selectOnlyProject: (id: string) => void;
  isProjectVisible: (projectId: string | null) => boolean;
  projectClones: ProjectClone[];
  cloneProject: (input: NewProjectInput) => void;
  removeProjectClone: (folder: string) => void;
  setProjectIcon: (projectId: string, icon: ProjectIcon) => void;
  setProjectPalette: (projectId: string, paletteId: ThemePaletteId | null) => void;
}

export const [useProjectsStore, provideProjects] = createSlice<ProjectsStore>('projects');
