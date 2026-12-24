import { useId, useState } from 'react';

import { soundEvents, type SoundEvent } from '@/domain/types';
import { Button, Panel, Switch, cx, focusRing, useSaveNotice } from '@/ui';
import { playSound } from './playSound';
import { useSoundsStore } from '@/store/sounds';

const SOUND_COPY: Record<SoundEvent, { label: string; when: string }> = {
  request: { label: 'New request', when: 'Plays when an agent needs your answer.' },
  ready: { label: 'Ready for review', when: 'Plays when a run is ready for your review.' },
  limit: { label: 'Low limit', when: 'Plays when a provider limit drops below 20%.' },
};

function VolumeRow() {
  const { soundSettings, setSoundSettings } = useSoundsStore();
  const notifySaved = useSaveNotice();
  const [draftVolume, setDraftVolume] = useState<number | null>(null);
  const volumeId = `${useId()}-volume`;
  const volumePct = Math.round((draftVolume ?? soundSettings.volume) * 100);
  const saveVolume = () => {
    if (draftVolume === null) return;
    setDraftVolume(null);
    if (draftVolume === soundSettings.volume) return;
    const before = soundSettings;
    setSoundSettings({ ...soundSettings, volume: draftVolume });
    notifySaved({
      key: 'sounds.volume',
      message: `Volume saved: ${String(Math.round(draftVolume * 100))}%`,
      undo: () => setSoundSettings(before),
    });
  };
  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-divider px-4 py-3">
      <label htmlFor={volumeId} className="text-style-label">
        Volume
      </label>
      <input
        id={volumeId}
        type="range"
        min={5}
        max={100}
        step={5}
        value={volumePct}
        aria-valuetext={`${String(volumePct)}%`}
        onChange={(event) => setDraftVolume(event.target.valueAsNumber / 100)}
        onPointerUp={saveVolume}
        onKeyUp={saveVolume}
        onBlur={saveVolume}
        className={cx(
          'h-1.5 min-w-32 max-w-xs flex-1 cursor-pointer appearance-none rounded-stack bg-border-strong accent-work',
          focusRing,
        )}
      />
      <span aria-hidden="true" className="w-10 text-right text-style-label tabular-nums">
        {volumePct}%
      </span>
    </div>
  );
}

export function SoundSettingsPanel() {
  const { soundSettings, setSoundSettings } = useSoundsStore();
  const notifySaved = useSaveNotice();
  const [previewFailed, setPreviewFailed] = useState(false);

  const id = useId();
  const headingId = `${id}-heading`;
  const hintId = `${id}-hint`;
  const before = soundSettings;
  const undo = () => setSoundSettings(before);

  const preview = async (event: SoundEvent) => {
    setPreviewFailed(!(await playSound(event, soundSettings.volume)));
  };

  return (
    <section aria-labelledby={headingId}>
      <Panel>
        <div className="flex items-start justify-between gap-3 border-b border-divider px-4 py-3">
          <div className="min-w-0">
            <h2 id={headingId} className="text-style-heading">
              Notification sounds
            </h2>
            <p id={hintId} className="text-style-caption mt-0.5">
              {soundSettings.enabled ? 'Sounds play for the projects you have selected.' : 'Sounds are off. You can still play a preview.'}
            </p>
          </div>
          <Switch
            checked={soundSettings.enabled}
            aria-label="Notification sounds"
            aria-describedby={hintId}
            className="mt-0.5"
            onCheckedChange={(enabled) => {
              setSoundSettings({ ...soundSettings, enabled });
              notifySaved({ key: 'sounds.enabled', message: `Notification sounds turned ${enabled ? 'on' : 'off'}`, undo });
            }}
          />
        </div>

        <VolumeRow />

        <ul aria-label="Sounds" className="divide-y divide-divider">
          {soundEvents.map((event) => {
            const { label, when } = SOUND_COPY[event];
            return (
              <li key={event} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="text-style-subheading">{label}</p>
                  <p className="text-style-caption">{when}</p>
                </div>
                <Button
                  size="sm"
                  aria-label={`Play sound: ${label}`}
                  onClick={() => {
                    void preview(event);
                  }}>
                  Play
                </Button>
              </li>
            );
          })}
        </ul>

        <p role="status" className="text-style-caption">
          {previewFailed ? (
            <span className="block border-t border-divider px-4 py-3">The sound could not play. Check that this browser allows audio.</span>
          ) : null}
        </p>
      </Panel>
    </section>
  );
}
