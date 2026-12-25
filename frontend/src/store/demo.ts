import { createOptionalSlice } from './createSlice';

export interface DemoControls {
  completeBlindRounds: (testId: string) => void;
}

export const [useDemoControls, provideDemoControls] = createOptionalSlice<DemoControls>();
