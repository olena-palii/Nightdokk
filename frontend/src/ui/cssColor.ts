import { useSyncExternalStore } from 'react';

function toHex(color: string): string | null {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const channels = [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

export function cssColor(token: string, fallback: string): string {
  const probe = document.createElement('span');
  probe.style.color = `var(${token})`;
  probe.style.display = 'none';
  document.documentElement.appendChild(probe);
  const computed = getComputedStyle(probe).color;
  probe.remove();
  return toHex(computed) ?? fallback;
}

export function cssFontSize(token: string, fallback: string): string {
  const probe = document.createElement('span');
  probe.style.fontSize = `var(${token})`;
  document.documentElement.appendChild(probe);
  const computed = getComputedStyle(probe).fontSize;
  probe.remove();
  return computed.endsWith('px') ? computed : fallback;
}

function watchTheme(notify: () => void): () => void {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-design'] });
  return () => observer.disconnect();
}

export function useThemeKey(): string {
  return useSyncExternalStore(
    watchTheme,
    () => `${document.documentElement.dataset['design'] ?? ''} ${document.documentElement.dataset['theme'] ?? 'light'}`,
    () => 'light',
  );
}

export function useThemeName(): string {
  return useSyncExternalStore(
    watchTheme,
    () => document.documentElement.dataset['theme'] ?? 'light',
    () => 'light',
  );
}
