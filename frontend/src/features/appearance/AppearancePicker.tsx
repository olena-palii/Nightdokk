import { useSyncExternalStore } from 'react';
import { Select, useSaveNotice } from '@/ui';
import { APPEARANCES, chooseAppearance, onAppearance, readAppearance, type Appearance } from './appearance';

const LABELS: Record<Appearance, string> = { system: 'Match the system', light: 'Light', dark: 'Dark' };

export function AppearancePicker() {
  const appearance = useSyncExternalStore(onAppearance, readAppearance);
  const notifySaved = useSaveNotice();
  return (
    <Select
      aria-label="Light or dark"
      className="w-44"
      value={appearance}
      options={APPEARANCES.map((value) => ({ value, label: LABELS[value] }))}
      onChange={(next) => {
        chooseAppearance(next);
        notifySaved({ key: 'appearance', message: `Light or dark: ${LABELS[next]}` });
      }}
    />
  );
}
