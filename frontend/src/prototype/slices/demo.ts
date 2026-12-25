import { useMemo } from 'react';
import type { DemoControls } from '@/store/demo';

export function useMockDemo(completeBlindRounds: DemoControls['completeBlindRounds']) {
  const store = useMemo<DemoControls>(() => ({ completeBlindRounds }), [completeBlindRounds]);
  return { store };
}
