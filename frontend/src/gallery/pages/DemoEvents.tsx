import { useEffect } from 'react';
import { DemoEventsPanel } from '@/features/demo-events/DemoEventsPanel';
import { NotificationSounds } from '@/features/notification-sounds/NotificationSounds';
import { PrototypeStoreProvider } from '@/prototype/store';
import { useDemoControls } from '@/store/demo';
import { Section } from '@/gallery/chrome';
import { RUN_SCENARIOS } from '@/gallery/runScenarios';

const IDLE_RUNS = RUN_SCENARIOS.filter((run) => run.status.state !== 'running');

function LowLimitPreview() {
  const simulate = useDemoControls()?.simulateEvent;
  useEffect(() => simulate?.('limit'), [simulate]);
  return <DemoEventsPanel />;
}

export function DemoEventsGalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      <Section title="Agents running, with sound" className="flex-col items-stretch">
        <PrototypeStoreProvider>
          <NotificationSounds />
          <DemoEventsPanel />
        </PrototypeStoreProvider>
      </Section>
      <Section title="No agent running" className="flex-col items-stretch">
        <PrototypeStoreProvider initialRuns={IDLE_RUNS}>
          <DemoEventsPanel />
        </PrototypeStoreProvider>
      </Section>
      <Section title="Limit already low" className="flex-col items-stretch">
        <PrototypeStoreProvider>
          <LowLimitPreview />
        </PrototypeStoreProvider>
      </Section>
    </div>
  );
}
