import type { Design, DesignStatus, NewIdea } from '@/domain/designs';
import type { DesignVersion } from '@/domain/designText';
import { createSlice } from './createSlice';

export interface DesignsStore {
  designs: readonly Design[];
  createIdea: (input: NewIdea) => string;
  write: (id: string, version: Omit<DesignVersion, 'at'>) => void;
  approveVersion: (id: string, version: number) => void;
  draftAnswer: (id: string, question: string, draft: string) => void;
  answerQuestions: (id: string) => void;
  acceptProof: (id: string, proofId: string) => void;
  chooseDesign: (storyId: string, id: string) => void;
  removeDesign: (storyId: string) => void;
  moveTo: (id: string, status: DesignStatus, text?: string) => void;
}

export const [useDesignsStore, provideDesigns] = createSlice<DesignsStore>('designs');
