import type { Approver, Manager, ManagerLanguage, ManagerProfile, ManagerSettings, RunAdvice } from '@/domain/managers';
import { createSlice } from './createSlice';

export type NewManager = Pick<Manager, 'name' | 'projectId' | 'goal'> & { boardIds: readonly string[] };

export interface ManagersStore {
  managers: readonly Manager[];
  profiles: readonly ManagerProfile[];
  chosen: Manager;
  chatOpen: boolean;
  language: ManagerLanguage;
  setLanguage: (language: ManagerLanguage) => void;
  advice: Readonly<Record<string, RunAdvice>>;
  chooseManager: (id: string) => void;
  setChatOpen: (open: boolean) => void;
  changeGoal: (id: string, goal: string) => void;
  draftAnswer: (id: string, question: string, draft: string) => void;
  answerQuestions: (id: string) => void;
  acceptProof: (id: string, proofId: string) => void;
  addManager: (input: NewManager) => string;
  renameManager: (id: string, name: string) => void;
  changeEmoji: (id: string, emoji: string) => void;
  changeSettings: (id: string, patch: Partial<ManagerSettings>) => void;
  setApprover: (id: string, approver: Approver) => void;
  updateProfile: (name: string, patch: Partial<Omit<ManagerProfile, 'name'>>) => void;
  leadBoard: (id: string, boardKey: string) => string | null;
  leaveBoard: (id: string, boardId: string) => void;
  archiveManager: (id: string) => void;
  restoreManager: (id: string) => void;
}

export const [useManagersStore, provideManagers] = createSlice<ManagersStore>('managers');
