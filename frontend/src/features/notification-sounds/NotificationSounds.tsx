import { useEffect, useRef } from 'react';

import { playSound } from './playSound';
import { newSoundEvents, soundSources, type SoundSources } from './soundSources';
import { useRunsStore } from '@/store/runs';
import { useLimitsStore } from '@/store/limits';
import { useProjectsStore } from '@/store/projects';
import { useSoundsStore } from '@/store/sounds';

export function NotificationSounds() {
  const { runs } = useRunsStore();
  const { limits } = useLimitsStore();
  const { isProjectVisible } = useProjectsStore();
  const { soundSettings } = useSoundsStore();
  const previousSources = useRef<SoundSources | null>(null);

  useEffect(() => {
    const previous = previousSources.current;
    const current = soundSources(runs, limits);
    previousSources.current = current;
    if (previous === null || !soundSettings.enabled) return;
    for (const event of newSoundEvents(previous, current, isProjectVisible)) {
      void playSound(event, soundSettings.volume);
    }
  }, [runs, limits, isProjectVisible, soundSettings]);

  return null;
}
