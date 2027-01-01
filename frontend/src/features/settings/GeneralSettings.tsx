import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react';
import { Button, Switch } from '@/ui';
import { AppearancePicker } from '@/features/appearance/AppearancePicker';
import { DesignPicker } from '@/features/appearance/DesignPicker';
import { designLabel, designOrFirst, followDefaultDesign, onDesign, shownDesign } from '@/features/appearance/design';
import { Problem, SettingRow, SettingsGroup } from '@/features/setting-rows/SettingRow';
import { useSaving } from '@/features/setting-rows/useSaving';
import { useBackupsStore } from '@/store/backups';
import { useDefaultThemeStore } from '@/store/defaultTheme';

function BackupsGroup() {
  const { autoBackup, failure, setAutoBackup, watch } = useBackupsStore();
  const { saving, save, forget, refusal, problem } = useSaving();
  const hintId = useId();
  useEffect(watch, [watch]);
  if (refusal !== null && refusal === failure) forget();

  return (
    <SettingsGroup title="Backups">
      <SettingRow
        title="Daily backups"
        hint="Copies the database once a day and keeps 7 daily and 4 weekly copies. Turning this on always makes a copy at once."
        hintId={hintId}>
        <Switch
          checked={autoBackup.status === 'ready' && autoBackup.value}
          disabled={autoBackup.status !== 'ready' || saving}
          aria-label="Daily backups"
          aria-describedby={hintId}
          onCheckedChange={(enabled) =>
            void save(() => setAutoBackup(enabled), { key: 'backups.auto', message: `Daily backups turned ${enabled ? 'on' : 'off'}` })
          }
        />
      </SettingRow>
      {autoBackup.status === 'unavailable' ? <Problem>Backup settings are unavailable: {autoBackup.reason}</Problem> : null}
      {failure ? <Problem>The last backup failed: {failure}</Problem> : null}
      {problem}
    </SettingsGroup>
  );
}

function useDefaultDesign() {
  const { defaultTheme, saveDefaultTheme } = useDefaultThemeStore();
  const shown = useSyncExternalStore(onDesign, shownDesign);
  const { saving, save, problem } = useSaving();
  const saved = defaultTheme.status === 'ready' ? designOrFirst(defaultTheme.value) : null;
  const saveShown = () =>
    void save(
      async () => {
        await saveDefaultTheme(shown);
        followDefaultDesign(shown);
      },
      { key: 'appearance.default-theme', message: `Default theme: ${designLabel(shown)}` },
    );
  return {
    saved,
    saveShown,
    canSave: saved !== null && saved !== shown && !saving,
    unavailable: defaultTheme.status === 'unavailable' ? defaultTheme.reason : null,
    problem,
  };
}

function AppearanceGroup() {
  const { saved, saveShown, canSave, unavailable, problem } = useDefaultDesign();
  return (
    <SettingsGroup title="Appearance">
      <SettingRow title="Theme" hint="The look of the whole app. Your choice is kept in this browser.">
        <DesignPicker />
      </SettingRow>
      <SettingRow
        title="Default theme"
        hint={`${saved === null ? '' : `${designLabel(saved)}. `}Every browser without a choice of its own opens in the default theme.`}>
        <Button disabled={!canSave} onClick={saveShown}>
          Save current as default
        </Button>
      </SettingRow>
      {unavailable ? <Problem>The default theme is unavailable: {unavailable}</Problem> : null}
      {problem}
      <SettingRow title="Light or dark" hint="Light, dark, or the same as your computer.">
        <AppearancePicker />
      </SettingRow>
    </SettingsGroup>
  );
}

export function GeneralSettings({ children }: { children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <AppearanceGroup />
      {children}
      <BackupsGroup />
    </div>
  );
}
