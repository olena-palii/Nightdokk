import type { ProjectArea } from '@/domain/projectAreas';
import type { SkillExpectation, SkillExpectations } from '@/domain/skillExpectation';
import type { Run } from '@/domain/types';
import { createSlice } from './createSlice';

export interface LibraryStore {
  definitionScopes: Readonly<Record<string, readonly string[]>>;
  agentSkills: Readonly<Record<string, readonly string[]>>;
  projectAreas: Readonly<Record<string, readonly ProjectArea[]>>;
  areasOf: (run: Run) => readonly ProjectArea[] | null;
  skillExpectations: SkillExpectations;
  setSkillExpectation: (skill: string, expectation: SkillExpectation | null) => void;
}

export const [useLibraryStore, provideLibrary] = createSlice<LibraryStore>('library');
