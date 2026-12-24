import type { SoundEvent } from '@/domain/types';
import { createOptionalSlice } from './createSlice';

export interface DemoControls {
  simulateEvent: (event: SoundEvent) => void;
  completeBlindRounds: (testId: string) => void;
}

export const [useDemoControls, provideDemoControls] = createOptionalSlice<DemoControls>();
