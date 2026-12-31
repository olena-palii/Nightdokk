import { useState } from 'react';
import type { ReportBlock, Run } from '@/domain/types';
import { Badge, Button, Chip, Select, SwipeCompare } from '@/ui';
import { Part } from '@/features/page-part/Part';
import { MockShot } from './MockShot';

function versionLabels(run: Run): string[] {
  const rounds = run.loops.length + 1;
  return [
    `Before · ${run.base}`,
    ...Array.from({ length: rounds }, (_, index) =>
      index === rounds - 1 ? `Round ${String(index + 1)} · current` : `Round ${String(index + 1)}`,
    ),
  ];
}

type Screens = Extract<ReportBlock, { kind: 'comparison' }>['screens'];
type Screen = Screens[number];
type CompareMode = 'side' | 'swipe';

interface Shot {
  version: number;
  final: boolean;
  name: string | undefined;
}

function ModeToggle({ mode, onChange }: { mode: CompareMode; onChange: (mode: CompareMode) => void }) {
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Comparison mode">
      {(['side', 'swipe'] as const).map((item) => (
        <Button
          key={item}
          size="sm"
          variant={mode === item ? 'primary' : 'secondary'}
          aria-pressed={mode === item}
          onClick={() => onChange(item)}>
          {item === 'side' ? 'Side-by-side' : 'Swipe'}
        </Button>
      ))}
    </div>
  );
}

function SideBySide({ screen, left, right }: { screen: Screen; left: Shot; right: Shot }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {[left, right].map((shot, index) => (
        <div key={index} className="space-y-1.5">
          <div className="text-style-label">{shot.name}</div>
          <MockShot kind={screen.kind} version={shot.version} final={shot.final} label={`${screen.title} (${shot.name ?? ''})`} />
        </div>
      ))}
    </div>
  );
}

function Shown({ screen, shot, label }: { screen: Screen; shot: Shot; label: string }) {
  return <MockShot kind={screen.kind} version={shot.version} final={shot.final} label={`${screen.title} ${label}`} />;
}

export function Comparison({ run, screens }: { run: Run; screens: Screens }) {
  const versions = versionLabels(run);
  const last = versions.length - 1;
  const [screenId, setScreenId] = useState(screens[0].id);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(last);
  const [compareMode, setCompareMode] = useState<CompareMode>('side');

  const activeScreen = screens.find(({ id }) => id === screenId) ?? screens[0];
  const leftVer = Math.min(left, last);
  const rightVer = Math.min(right, last);
  const versionOptions = versions.map((label, idx) => ({ value: String(idx), label }));
  const leftShot = { version: leftVer, final: leftVer === last, name: versions[leftVer] };
  const rightShot = { version: rightVer, final: rightVer === last, name: versions[rightVer] };

  return (
    <Part title="Before and after" aside={<ModeToggle mode={compareMode} onChange={setCompareMode} />}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Captured screens">
            {screens.map((scr) => (
              <Chip key={scr.id} selected={scr.id === activeScreen.id} onClick={() => setScreenId(scr.id)}>
                {scr.title}
              </Chip>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Baseline version"
              value={String(leftVer)}
              onChange={(val) => setLeft(Number(val))}
              options={versionOptions}
            />
            <span className="text-style-caption">vs</span>
            <Select
              aria-label="Target version"
              value={String(rightVer)}
              onChange={(val) => setRight(Number(val))}
              options={versionOptions}
            />
          </div>
        </div>

        <p className="flex flex-wrap items-center gap-2 text-style-caption">
          <Badge tone="quiet">{activeScreen.change}</Badge>
          {activeScreen.caption}
        </p>

        {compareMode === 'side' ? (
          <SideBySide screen={activeScreen} left={leftShot} right={rightShot} />
        ) : (
          <SwipeCompare
            label="Screenshot comparison slider"
            before={<Shown screen={activeScreen} shot={leftShot} label="baseline" />}
            after={<Shown screen={activeScreen} shot={rightShot} label="target" />}
          />
        )}
      </div>
    </Part>
  );
}
