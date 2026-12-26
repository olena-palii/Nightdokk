import { useLayoutEffect, useRef } from 'react';
import { useProfilesStore } from '@/store/profiles';

export function useLinkedProfile(profile: string | undefined, onStage: boolean): { known: boolean } {
  const { savedNames, setEditing } = useProfilesStore();
  const opened = useRef<string | undefined>(undefined);
  const known = profile === undefined || savedNames.includes(profile);
  useLayoutEffect(() => {
    if (profile === undefined && !onStage) opened.current = undefined;
    if (profile === undefined || !known || opened.current === profile) return;
    opened.current = profile;
    setEditing(profile);
  }, [profile, onStage, known, setEditing]);
  return { known };
}
