import type { Manager } from '@/domain/managers';
import { createSlice } from './createSlice';

export interface ManagersStore {
  managers: readonly Manager[];
  acceptProof: (id: string, proofId: string) => void;
}

export const [useManagersStore, provideManagers] = createSlice<ManagersStore>('managers');
