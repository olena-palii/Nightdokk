import { useLayoutEffect, useRef } from 'react';
import { useProfilesStore } from '@/store/profiles';

export function useLinkedProfile(profile: string | undefined): { known: boolean } {
  const { savedNames, setEditing } = useProfilesStore();
  const opened = useRef<string | undefined>(undefined);
  const known = profile === undefined || savedNames.includes(profile);
  useLayoutEffect(() => {
    if (profile === undefined || !known || opened.current === profile) return;
    opened.current = profile;
    setEditing(profile);
  }, [profile, known, setEditing]);
  return { known };
}
