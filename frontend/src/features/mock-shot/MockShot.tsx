import type { ReactNode } from 'react';
import type { ScreenKind } from '@/domain/types';
import { Panel } from '@/ui';

export interface MockShotProps {
  kind: ScreenKind;
  version: number;
  final: boolean;
  label: string;
  phone?: boolean;
}

const BAR_X = [84, 120, 156, 192, 228, 264];
const ROW_Y = [52, 74, 96, 118, 140, 162];

interface ScreenProps {
  changed: boolean;
  final: boolean;
}

function TableScreen({ changed, final }: ScreenProps) {
  return (
    <>
      {final && <rect x="258" y="27" width="44" height="9" fill="var(--color-accent)" />}
      {ROW_Y.map((y, row) => (
        <g key={y}>
          <rect x="70" y={y - 8} width="236" height="1" fill="var(--color-border)" />
          <rect x="70" y={y} width={row % 2 === 0 ? 96 : 78} height="5" fill="var(--color-border-strong)" />
          <rect x="186" y={y} width="46" height="5" fill="var(--color-border)" />
          {changed && (row === 1 || row === 4) && <rect x="262" y={y - 2} width="40" height="9" fill="var(--color-attention)" />}
        </g>
      ))}
    </>
  );
}

function DialogScreen({ changed, final }: ScreenProps) {
  if (!changed) {
    return (
      <>
        <rect x="96" y="60" width="184" height="96" fill="none" stroke="var(--color-border-strong)" strokeDasharray="4 4" />
        <text x="188" y="112" textAnchor="middle" fontSize="11" fill="var(--color-text-faint)">
          Not in this version
        </text>
      </>
    );
  }
  return (
    <>
      <rect x="96" y="52" width="184" height="112" fill="var(--color-surface-elevated)" stroke="var(--color-border-strong)" />
      <rect x="96" y="52" width="3" height="112" fill="var(--color-attention)" />
      <rect x="110" y="66" width="96" height="7" fill="var(--color-text)" />
      {[84, 96, 108].map((y) => (
        <rect key={y} x="110" y={y} width={y === 108 ? 92 : 152} height="5" fill="var(--color-border-strong)" />
      ))}
      {final && <rect x="110" y="122" width="70" height="5" fill="var(--color-accent)" />}
      <rect x="224" y="140" width="44" height="14" fill="var(--color-accent)" />
      {final && <rect x="172" y="140" width="44" height="14" fill="none" stroke="var(--color-border-strong)" />}
    </>
  );
}

function ChartScreen({ changed, final }: ScreenProps) {
  return (
    <>
      <rect x="70" y="172" width="236" height="1" fill="var(--color-border-strong)" />
      {(final ? [44, 76, 58, 86, 34, 62] : [44, 70, 58, 96, 34, 62]).map((height, index) => (
        <g key={BAR_X[index]}>
          <rect
            x={BAR_X[index]}
            y={172 - height}
            width="22"
            height={height}
            fill={changed ? 'var(--color-accent)' : 'var(--color-border-strong)'}
            opacity={changed && index % 2 === 1 ? 0.55 : 1}
          />
          {final && <rect x={BAR_X[index]} y={162 - height} width="22" height="4" fill="var(--color-border-strong)" />}
        </g>
      ))}
      {final && (
        <>
          <rect x="244" y="28" width="8" height="7" fill="var(--color-accent)" />
          <rect x="256" y="29" width="46" height="5" fill="var(--color-border-strong)" />
        </>
      )}
    </>
  );
}

function SettingsScreen({ final }: ScreenProps) {
  return (
    <>
      <rect x="70" y="48" width="236" height={final ? 118 : 74} fill="var(--color-surface-elevated)" stroke="var(--color-border)" />
      <text x="82" y="68" fontSize="12" fontWeight="600" fill="var(--color-heading)">
        Backups
      </text>
      <rect x="70" y="78" width="236" height="1" fill="var(--color-border)" />
      <text x="82" y="96" fontSize="11" fill="var(--color-text)">
        Daily backups
      </text>
      <rect x="82" y="104" width="24" height="12" rx="6" fill="var(--color-accent)" />
      <circle cx="100" cy="110" r="4" fill="var(--color-on-primary)" />
      {final && (
        <>
          <rect x="70" y="124" width="236" height="1" fill="var(--color-border)" />
          <text x="82" y="148" fontSize="11" fill="var(--color-text)">
            Last backup
          </text>
          <text x="294" y="148" fontSize="11" textAnchor="end" fill="var(--color-text)">
            Today at 03:00
          </text>
        </>
      )}
    </>
  );
}

const SCREENS: Record<ScreenKind, (props: ScreenProps) => ReactNode> = {
  table: TableScreen,
  dialog: DialogScreen,
  chart: ChartScreen,
  settings: SettingsScreen,
};

export function MockShot({ kind, version, final, label, phone = false }: MockShotProps) {
  const Screen = SCREENS[kind];
  return (
    <Panel as="svg" className="block w-full" viewBox={phone ? '64 0 248 320' : '0 0 320 200'} role="img" aria-label={label}>
      <rect x={phone ? 64 : 0} width="320" height="18" fill="var(--color-surface-subtle)" />
      {[10, 20, 30].map((cx) => (
        <circle key={cx} cx={phone ? cx + 64 : cx} cy="9" r="3" fill="var(--color-border-strong)" />
      ))}
      <rect y="18" width="56" height="182" fill="var(--color-surface-muted)" />
      {[32, 46, 60, 74].map((y) => (
        <rect
          key={y}
          x="8"
          y={y}
          width={y === 46 ? 40 : 32}
          height="5"
          fill={y === 46 ? 'var(--color-text-muted)' : 'var(--color-border-strong)'}
        />
      ))}
      <rect x="70" y="28" width="86" height="7" fill="var(--color-text-muted)" />
      <Screen changed={version > 0} final={final} />
    </Panel>
  );
}
