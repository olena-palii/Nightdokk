import { ChevronsLeftRight } from 'lucide-react';
import { useState } from 'react';
import type { ReportBlock, Run } from '@/domain/types';
import { Badge, Button, Chip, Select, Panel, cx, focusRing } from '@/ui';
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

function Swipe({
  screen,
  left,
  right,
  swipePct,
  onSwipe,
}: {
  screen: Screen;
  left: Shot;
  right: Shot;
  swipePct: number;
  onSwipe: (pct: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2" role="group" aria-label="Show one version">
        {[
          { text: 'Before', pct: 100 },
          { text: 'After', pct: 0 },
        ].map(({ text, pct }) => (
          <button
            key={text}
            type="button"
            aria-pressed={swipePct === pct}
            onClick={() => onSwipe(pct)}
            className={cx('touch-target cursor-pointer rounded-control text-style-caption hover:text-heading', focusRing)}>
            {text}
          </button>
        ))}
      </div>
      <Panel className="relative overflow-hidden focus-within:ring-2 focus-within:ring-focus bg-transparent">
        <MockShot kind={screen.kind} version={right.version} final={right.final} label={`${screen.title} target`} />
        <div className="pointer-events-none absolute inset-0" style={{ clipPath: `inset(0 ${String(100 - swipePct)}% 0 0)` }}>
          <MockShot kind={screen.kind} version={left.version} final={left.final} label={`${screen.title} baseline`} />
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-primary" style={{ left: String(swipePct) + '%' }}>
          <span className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 bg-primary p-1.5 rounded-control text-on-primary">
            <ChevronsLeftRight size={18} />
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={swipePct}
          aria-label="Screenshot comparison slider"
          onChange={(event) => onSwipe(event.target.valueAsNumber)}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </Panel>
    </div>
  );
}

export function Comparison({ run, screens }: { run: Run; screens: Screens }) {
  const versions = versionLabels(run);
  const last = versions.length - 1;
  const [screenId, setScreenId] = useState(screens[0].id);
  const [left, setLeft] = useState(0);
  const [right, setRight] = useState(last);
  const [compareMode, setCompareMode] = useState<CompareMode>('side');
  const [swipePct, setSwipePct] = useState(50);

  const activeScreen = screens.find(({ id }) => id === screenId) ?? screens[0];
  const leftVer = Math.min(left, last);
  const rightVer = Math.min(right, last);
  const versionOptions = versions.map((label, idx) => ({ value: String(idx), label }));
  const leftShot = { version: leftVer, final: leftVer === last, name: versions[leftVer] };
  const rightShot = { version: rightVer, final: rightVer === last, name: versions[rightVer] };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-style-heading">Before and after</h2>
        <ModeToggle mode={compareMode} onChange={setCompareMode} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Captured screens">
          {screens.map((scr) => (
            <Chip key={scr.id} selected={scr.id === activeScreen.id} onClick={() => setScreenId(scr.id)}>
              {scr.title}
            </Chip>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="Baseline version" value={String(leftVer)} onChange={(val) => setLeft(Number(val))} options={versionOptions} />
          <span className="text-style-caption">vs</span>
          <Select aria-label="Target version" value={String(rightVer)} onChange={(val) => setRight(Number(val))} options={versionOptions} />
        </div>
      </div>

      <p className="flex flex-wrap items-center gap-2 text-style-caption">
        <Badge tone="quiet">{activeScreen.change}</Badge>
        {activeScreen.caption}
      </p>

      {compareMode === 'side' ? (
        <SideBySide screen={activeScreen} left={leftShot} right={rightShot} />
      ) : (
        <Swipe screen={activeScreen} left={leftShot} right={rightShot} swipePct={swipePct} onSwipe={setSwipePct} />
      )}
    </section>
  );
}
