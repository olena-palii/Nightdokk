import { useId, useSyncExternalStore } from 'react';
import { SettingRow, SettingsGroup } from '@/features/setting-rows/SettingRow';
import { useSaving } from '@/features/setting-rows/useSaving';
import { Switch } from '@/ui';
import { noticeState, onNoticeState, turnNoticesOff, turnNoticesOn, type NoticeState } from './browserNotice';

const WHEN = 'When a question or an approval starts to wait for you while you look at something else. Kept in this browser.';
const HINTS: Record<NoticeState, string> = {
  on: WHEN,
  off: WHEN,
  blocked: 'Your browser blocks notifications from Nightdokk. Allow them in its settings for this site.',
  unavailable:
    'This browser shows notifications only over HTTPS or on the computer that runs Nightdokk. The title of the tab still shows how many things wait.',
};

export function NotificationsGroup() {
  const state = useSyncExternalStore(onNoticeState, noticeState);
  const { saving, save, problem } = useSaving();
  const hintId = useId();
  const change = async (enabled: boolean) => {
    if (enabled) await turnNoticesOn();
    else turnNoticesOff();
    if (enabled && noticeState() !== 'on') throw new Error('the browser did not allow notifications');
  };
  return (
    <SettingsGroup title="Notifications">
      <SettingRow title="Browser notifications" hint={HINTS[state]} hintId={hintId}>
        <Switch
          checked={state === 'on'}
          disabled={state === 'blocked' || state === 'unavailable' || saving}
          aria-label="Browser notifications"
          aria-describedby={hintId}
          onCheckedChange={(enabled) =>
            void save(() => change(enabled), {
              key: 'notifications.browser',
              message: `Browser notifications turned ${enabled ? 'on' : 'off'}`,
            })
          }
        />
      </SettingRow>
      {problem}
    </SettingsGroup>
  );
}
