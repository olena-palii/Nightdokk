import type { Design, NewIdea } from '@/domain/designs';
import { createSlice } from './createSlice';

export interface DesignsStore {
  designs: readonly Design[];
  createIdea: (input: NewIdea) => string;
  approveVersion: (id: string, version: number) => void;
  acceptProof: (id: string, proofId: string) => void;
}

export const [useDesignsStore, provideDesigns] = createSlice<DesignsStore>('designs');
