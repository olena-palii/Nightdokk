import { AccountsPanel } from '@/features/accounts/AccountsPanel';
import { ModelsPanel } from '@/features/models/ModelsPanel';
import { SoundSettingsPanel } from '@/features/notification-sounds/SoundSettingsPanel';
import { RunLimitsPanel } from '@/features/run-limits/RunLimitsPanel';
import { RunsAtOncePanel } from '@/features/runs-at-once/RunsAtOncePanel';
import { GeneralSettings } from './GeneralSettings';
import { LanguagePanel } from './LanguagePanel';
import { RemoteAccessPanel } from '@/features/remote-access/RemoteAccessPanel';
import { UpdatePanel } from '@/features/updates/UpdatePanel';
import { RollbackBlock, RollbackNote } from '@/features/version-rollback/RollbackBlock';
import { SettingsPage, type SettingsAddress } from './SettingsPage';

export function SettingsView(address: SettingsAddress) {
  return (
    <SettingsPage
      {...address}
      sections={[
        {
          id: 'general',
          label: 'General',
          content: (
            <GeneralSettings>
              <LanguagePanel />
            </GeneralSettings>
          ),
        },
        {
          id: 'limits',
          label: 'Run Limits',
          content: (
            <div className="space-y-4">
              <RunsAtOncePanel />
              <RunLimitsPanel />
            </div>
          ),
        },
        { id: 'sounds', label: 'Sounds', content: <SoundSettingsPanel /> },
        { id: 'remote-access', label: 'Remote access', content: <RemoteAccessPanel /> },
        { id: 'accounts', label: 'Accounts', content: <AccountsPanel /> },
        { id: 'models', label: 'Models', content: <ModelsPanel /> },
        {
          id: 'update',
          label: 'Update',
          content: (
            <div className="space-y-4">
              <UpdatePanel note={<RollbackNote />} />
              <RollbackBlock />
            </div>
          ),
        },
      ]}
    />
  );
}
