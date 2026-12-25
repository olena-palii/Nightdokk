import { SoundSettingsPanel } from '@/features/notification-sounds/SoundSettingsPanel';
import { RunLimitsPanel } from '@/features/run-limits/RunLimitsPanel';
import { GeneralSettings } from './GeneralSettings';
import { SettingsPage } from './SettingsPage';

export function SettingsView() {
  return (
    <SettingsPage
      sections={[
        { id: 'general', label: 'General', content: <GeneralSettings /> },
        { id: 'limits', label: 'Run Limits', content: <RunLimitsPanel /> },
        { id: 'sounds', label: 'Sounds', content: <SoundSettingsPanel /> },
      ]}
    />
  );
}
