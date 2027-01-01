import type { WaitingItem } from '@/domain/waitingItems';

export type NoticeState = 'on' | 'off' | 'blocked' | 'unavailable';

const STORAGE_KEY = 'nightdokk:notifications';
const listeners = new Set<() => void>();

function readChoice(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function noticeState(): NoticeState {
  if (!window.isSecureContext || !('Notification' in window)) return 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && readChoice() === 'on' ? 'on' : 'off';
}

export function onNoticeState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function choose(choice: 'on' | 'off'): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, choice);
  } finally {
    for (const listener of listeners) listener();
  }
}

export const turnNoticesOff = () => choose('off');

export async function turnNoticesOn(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission === 'granted') new Notification('Nightdokk notifications are on', { tag: 'nightdokk' });
  choose(permission === 'granted' ? 'on' : 'off');
}

export function showNotice({ key, title, text, address }: WaitingItem): void {
  if (noticeState() !== 'on' || document.hasFocus()) return;
  try {
    const notice = new Notification(title, { body: text, tag: key });
    notice.onclick = () => {
      window.focus();
      window.location.hash = address;
      notice.close();
    };
  } catch (error) {
    console.warn('The browser refused a notification', error);
  }
}
