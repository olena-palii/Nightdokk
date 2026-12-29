import type { Manager } from '@/domain/managers';
import { createSlice } from './createSlice';

export type NewManager = Pick<Manager, 'name' | 'projectId' | 'boardId' | 'goal'>;

export interface ManagersStore {
  managers: readonly Manager[];
  draftAnswer: (id: string, question: string, draft: string) => void;
  answerQuestions: (id: string) => void;
  acceptProof: (id: string, proofId: string) => void;
  addManager: (input: NewManager) => string;
  renameManager: (id: string, name: string) => void;
  changeEmoji: (id: string, emoji: string) => void;
  archiveManager: (id: string) => void;
  restoreManager: (id: string) => void;
}

export const [useManagersStore, provideManagers] = createSlice<ManagersStore>('managers');
