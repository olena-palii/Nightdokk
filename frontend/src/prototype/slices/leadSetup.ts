import { useMemo, useState } from 'react';
import type { LeadProfile } from '@/domain/leadSetup';
import { patchByName } from '@/domain/leadSetup';
import { DEFAULT_LEAD_PROFILE, LEAD_PROFILES } from '@/mocks/leadProfiles';
import type { LeadSetupStore } from '@/store/leadSetup';

export function useMockLeadSetup(initialProfiles = LEAD_PROFILES): LeadSetupStore {
  const [profiles, setProfiles] = useState(initialProfiles);
  const [chosen, setChosen] = useState<Readonly<Record<string, string>>>({});
  return useMemo(() => {
    const profileOf = (projectId: string) => {
      const profile = profiles.find(({ name }) => name === (chosen[projectId] ?? DEFAULT_LEAD_PROFILE));
      if (!profile) throw new Error(`Project ${projectId} has an unknown lead profile`);
      return profile;
    };
    const choose = (projectId: string, name: string) => setChosen((current) => ({ ...current, [projectId]: name }));
    return {
      profiles,
      profileOf,
      choose,
      update: (name, patch) => setProfiles((current) => patchByName<LeadProfile>(current, name, patch)),
      copy: (projectId, name) => {
        setProfiles((current) => [...current, { ...profileOf(projectId), name: name.trim() }]);
        choose(projectId, name.trim());
      },
    };
  }, [profiles, chosen]);
}
