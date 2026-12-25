import type { SkillExpectation, SkillExpectations } from '@/domain/skillExpectation';
import { createSlice } from './createSlice';

export interface LibraryStore {
  definitionScopes: Readonly<Record<string, readonly string[]>>;
  agentSkills: Readonly<Record<string, readonly string[]>>;
  skillExpectations: SkillExpectations;
  setSkillExpectation: (skill: string, expectation: SkillExpectation | null) => void;
}

export const [useLibraryStore, provideLibrary] = createSlice<LibraryStore>('library');
