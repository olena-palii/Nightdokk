import { useEffect } from 'react';
import { useDefaultThemeStore } from '@/store/defaultTheme';
import { applyDefaultDesign } from './design';

export function DefaultDesign() {
  const { defaultTheme } = useDefaultThemeStore();
  const ready = defaultTheme.status === 'ready';
  const name = ready ? defaultTheme.value : null;
  useEffect(() => {
    if (ready) applyDefaultDesign(name);
  }, [ready, name]);
  return null;
}
