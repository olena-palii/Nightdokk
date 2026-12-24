import type { SoundSettings } from '@/domain/types';
import { createSlice } from './createSlice';

export interface SoundsStore {
  soundSettings: SoundSettings;
  setSoundSettings: (settings: SoundSettings) => void;
}

export const [useSoundsStore, provideSounds] = createSlice<SoundsStore>('sounds');
