import type { ProjectDocs } from '@/domain/projectDocs';
import { createSlice } from './createSlice';

export interface ProjectDocsStore {
  projectDocs: readonly ProjectDocs[];
}

export const [useProjectDocsStore, provideProjectDocs] = createSlice<ProjectDocsStore>('projectDocs');
