import { InProgressIcon, STAGE_BOX_LABELS, StageBar, StageTrack, stageBoxStates, type StageBoxState, type StageTrackItem } from '@/ui';
import { Example, Section } from '@/gallery/chrome';

const STAGE_DEMO_LABELS = ['Work', 'G1 Checks', 'G2 Review', 'You'] as const;

function demoTrack(states: readonly StageBoxState[]): StageTrackItem[] {
  return STAGE_DEMO_LABELS.map((label, index) => ({
    id: label,
    label,
    shortLabel: label,
    state: states[index] ?? 'not_started',
    attempt: 1,
  }));
}

function repeatedTrack(attempt: number): StageTrackItem[] {
  return demoTrack(['done', 'working']).map((item) => (item.state === 'working' ? { ...item, attempt } : item));
}

function trackWithCurrent(state: StageBoxState): StageTrackItem[] {
  return demoTrack(state === 'not_started' ? [] : ['skipped', 'done', state]);
}

export function StageTrackPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="In progress">
        <Example title="Agents, designs and steps">
          <span className="flex text-info">
            <InProgressIcon size={17} strokeWidth={1.5} role="img" aria-label="In progress" />
          </span>
        </Example>
      </Section>

      <Section title="Agents table" className="flex-col items-stretch">
        {stageBoxStates.map((state) => (
          <Example key={state} title={STAGE_BOX_LABELS[state]}>
            <div className="w-56">
              <StageBar items={trackWithCurrent(state)} />
            </div>
          </Example>
        ))}
        <Example title="third attempt">
          <div className="w-56">
            <StageBar items={repeatedTrack(3)} />
          </div>
        </Example>
      </Section>

      <Section title="Run details" className="flex-col items-stretch">
        {stageBoxStates.map((state) => (
          <Example key={state} title={STAGE_BOX_LABELS[state]}>
            <StageTrack items={trackWithCurrent(state)} />
          </Example>
        ))}
        <Example title="Third attempt">
          <StageTrack items={repeatedTrack(3)} />
        </Example>
      </Section>
    </div>
  );
}
