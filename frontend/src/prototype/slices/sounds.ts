import { useMemo, useState } from 'react';
import type { SoundSettings } from '@/domain/types';
import type { SoundsStore } from '@/store/sounds';

export function useMockSounds() {
  const [soundSettings, setSoundSettings] = useState<SoundSettings>({ enabled: true, volume: 0.6 });
  const store = useMemo<SoundsStore>(() => ({ soundSettings, setSoundSettings }), [soundSettings]);
  return { store };
}
