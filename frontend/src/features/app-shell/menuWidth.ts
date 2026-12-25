import { useCallback, useState } from 'react';

const STORAGE_KEY = 'nightdokk:menu';
const COLLAPSED = 'icons';

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === COLLAPSED;
  } catch {
    return false;
  }
}

function keepCollapsed(collapsed: boolean): void {
  try {
    if (collapsed) window.localStorage.setItem(STORAGE_KEY, COLLAPSED);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    return;
  }
}

export function useMenuWidth() {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = useCallback(() => {
    setCollapsed(!collapsed);
    keepCollapsed(!collapsed);
  }, [collapsed]);
  return { collapsed, toggle };
}
