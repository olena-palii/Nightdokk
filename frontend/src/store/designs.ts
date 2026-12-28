import type { Design, NewIdea } from '@/domain/designs';
import { createSlice } from './createSlice';

export interface DesignsStore {
  designs: readonly Design[];
  createIdea: (input: NewIdea) => string;
}

export const [useDesignsStore, provideDesigns] = createSlice<DesignsStore>('designs');
