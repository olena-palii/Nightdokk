import { useEffect } from 'react';
import { SoundSettingsPanel } from '@/features/notification-sounds/SoundSettingsPanel';
import { PrototypeStoreProvider } from '@/prototype/store';
import type { SoundSettings } from '@/domain/types';
import { Section } from '@/gallery/chrome';
import { useSoundsStore } from '@/store/sounds';

const STATES: readonly { title: string; settings: SoundSettings }[] = [
  { title: 'Sounds on', settings: { enabled: true, volume: 0.6 } },
  { title: 'Sounds off', settings: { enabled: false, volume: 0.3 } },
];

function SoundSettingsPreview({ settings }: { settings: SoundSettings }) {
  const { setSoundSettings } = useSoundsStore();
  useEffect(() => setSoundSettings(settings), [setSoundSettings, settings]);
  return <SoundSettingsPanel />;
}

export function NotificationSoundsGalleryPage() {
  return (
    <div className="flex flex-col gap-6">
      {STATES.map(({ title, settings }) => (
        <Section key={title} title={title} className="flex-col items-stretch">
          <PrototypeStoreProvider>
            <SoundSettingsPreview settings={settings} />
          </PrototypeStoreProvider>
        </Section>
      ))}
    </div>
  );
}
