import type { Design, NewIdea } from '@/domain/designs';
import type { DesignVersion } from '@/domain/designText';
import { createSlice } from './createSlice';

export interface DesignsStore {
  designs: readonly Design[];
  createIdea: (input: NewIdea) => string;
  write: (id: string, version: Omit<DesignVersion, 'at'>) => void;
  approveVersion: (id: string, version: number) => void;
  draftAnswer: (id: string, question: string, draft: string) => void;
  answerQuestions: (id: string) => void;
}

export const [useDesignsStore, provideDesigns] = createSlice<DesignsStore>('designs');
