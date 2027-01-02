import type { ProjectSetup } from '@/domain/projectSetup';
import { createSlice } from './createSlice';

export interface ProjectSetupStore {
  setupOf: (projectId: string) => ProjectSetup;
  update: (projectId: string, patch: Partial<ProjectSetup>) => void;
  startLike: (projectId: string, fromId: string | null) => void;
}

export const [useProjectSetupStore, provideProjectSetup] = createSlice<ProjectSetupStore>('projectSetup');
