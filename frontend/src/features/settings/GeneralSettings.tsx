import { useId, useState, type ReactNode } from 'react';
import { Panel, Switch, useSaveNotice } from '@/ui';
import { AppearancePicker } from '@/features/appearance/AppearancePicker';
import { DesignPicker } from '@/features/appearance/DesignPicker';
import { useBackupsStore } from '@/store/backups';

function SettingRow({ title, hint, hintId, children }: { title: string; hint: string; hintId?: string; children: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-style-subheading">{title}</p>
        <p id={hintId} className="text-style-caption">
          {hint}
        </p>
      </div>
      {children}
    </li>
  );
}

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <h2 id={headingId} className="text-style-heading border-b border-divider px-4 py-3">
          {title}
        </h2>
        <ul className="divide-y divide-divider">{children}</ul>
      </Panel>
    </section>
  );
}

function BackupsGroup() {
  const { autoBackup, setAutoBackup } = useBackupsStore();
  const notifySaved = useSaveNotice();
  const hintId = useId();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const save = async (enabled: boolean) => {
    setSaving(true);
    setFailure(null);
    try {
      await setAutoBackup(enabled);
      notifySaved({ key: 'backups.auto', message: `Daily backups turned ${enabled ? 'on' : 'off'}` });
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsGroup title="Backups">
      <SettingRow
        title="Daily backups"
        hint="Copies the database once a day and keeps 7 daily and 4 weekly copies. Turning this on always makes a copy at once."
        hintId={hintId}>
        <Switch
          checked={autoBackup.status === 'ready' && autoBackup.enabled}
          disabled={autoBackup.status !== 'ready' || saving}
          aria-label="Daily backups"
          aria-describedby={hintId}
          onCheckedChange={(enabled) => void save(enabled)}
        />
      </SettingRow>
      {autoBackup.status === 'unavailable' ? (
        <li role="alert" className="text-style-caption px-4 py-3 font-semibold text-danger-text">
          Backup settings are unavailable: {autoBackup.reason}
        </li>
      ) : null}
      {failure ? (
        <li role="alert" className="text-style-caption px-4 py-3 font-semibold text-danger-text">
          The change was not saved: {failure}
        </li>
      ) : null}
    </SettingsGroup>
  );
}

function AppearanceGroup() {
  return (
    <SettingsGroup title="Appearance">
      <SettingRow title="Theme" hint="The look of the whole app. Kept in this browser.">
        <DesignPicker />
      </SettingRow>
      <SettingRow title="Light or dark" hint="Light, dark, or the same as your computer.">
        <AppearancePicker />
      </SettingRow>
    </SettingsGroup>
  );
}

export function GeneralSettings() {
  return (
    <div className="space-y-4">
      <AppearanceGroup />
      <BackupsGroup />
    </div>
  );
}
