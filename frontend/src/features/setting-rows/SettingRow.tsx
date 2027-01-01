import type { ReactNode } from 'react';
import { TitledPanel } from '@/ui';

export function SettingRow({ title, hint, hintId, children }: { title: string; hint: string; hintId?: string; children: ReactNode }) {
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

export function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <TitledPanel title={title}>
      <ul className="divide-y divide-divider">{children}</ul>
    </TitledPanel>
  );
}

export function Problem({ children }: { children: ReactNode }) {
  return (
    <li role="alert" className="text-style-caption px-4 py-3 font-semibold text-danger-text">
      {children}
    </li>
  );
}
