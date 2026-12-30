import type { ReactNode } from 'react';
import type { ManagerProfile } from '@/domain/managers';
import { SetupHead, type SetupTab } from '@/features/agent-setup/SetupHead';
import { useManagersStore } from '@/store/managers';
import { EmptyState, Panel, Select } from '@/ui';
import { LanguagePanel } from './LanguagePanel';
import { ProfileBlocks } from './ProfileBlocks';

function ProfileChooser({ profile, onChoose }: { profile: ManagerProfile; onChoose: (name: string) => void }) {
  const { profiles } = useManagersStore();
  return (
    <Panel padding="md" className="space-y-3">
      <h2 className="text-style-heading">Manager profile</h2>
      <Select
        aria-label="Manager profile"
        className="w-80 max-w-full"
        value={profile.name}
        options={profiles.map(({ name }) => ({ value: name, label: name }))}
        onChange={onChoose}
      />
      <p className="text-style-caption">{profile.about}</p>
    </Panel>
  );
}

interface ManagerProfilesViewProps {
  back?: ReactNode;
  profileName: string | null;
  onChoose: (name: string) => void;
  onTabChange: (tab: SetupTab) => void;
}

export function ManagerProfilesView({ back, profileName, onChoose, onTabChange }: ManagerProfilesViewProps) {
  const { profiles, updateProfile } = useManagersStore();
  const profile = profileName === null ? profiles[0] : profiles.find(({ name }) => name === profileName);
  return (
    <div className="space-y-6">
      {back}
      <SetupHead tab="managers" subtitle="How every manager with the chosen profile works." onTabChange={onTabChange} />
      <LanguagePanel />
      {profile ? (
        <>
          <ProfileChooser profile={profile} onChoose={onChoose} />
          <ProfileBlocks profile={profile} update={(patch) => updateProfile(profile.name, patch)} />
        </>
      ) : (
        <EmptyState>There is no such manager profile.</EmptyState>
      )}
    </div>
  );
}
