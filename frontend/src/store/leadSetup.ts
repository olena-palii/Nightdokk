import type { LeadProfile } from '@/domain/leadSetup';
import { createSlice } from './createSlice';

export type LeadProfileChange = Partial<Omit<LeadProfile, 'name'>>;

export interface LeadSetupStore {
  profiles: readonly LeadProfile[];
  profileOf: (projectId: string) => LeadProfile;
  choose: (projectId: string, name: string) => void;
  update: (name: string, patch: LeadProfileChange) => void;
  copy: (projectId: string, name: string) => void;
}

export const [useLeadSetupStore, provideLeadSetup] = createSlice<LeadSetupStore>('leadSetup');
