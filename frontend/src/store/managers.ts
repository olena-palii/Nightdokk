import type { Manager } from '@/domain/managers';
import { createSlice } from './createSlice';

export interface ManagersStore {
  managers: readonly Manager[];
}

export const [useManagersStore, provideManagers] = createSlice<ManagersStore>('managers');
