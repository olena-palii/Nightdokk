import type { BlindOptionKey, BlindTest, CreateBlindTestInput } from '@/features/blind-test-data/blindTestTypes';
import { createSlice } from './createSlice';

export interface BlindTestsStore {
  blindTests: BlindTest[];
  createBlindTest: (input: CreateBlindTestInput) => string;
  pickBlindOption: (testId: string, roundNumber: number, option: BlindOptionKey) => void;
  setBlindRoundNote: (testId: string, roundNumber: number, note: string) => void;
  saveBlindJudging: (testId: string) => void;
}

export const [useBlindTestsStore, provideBlindTests] = createSlice<BlindTestsStore>('blind tests');
