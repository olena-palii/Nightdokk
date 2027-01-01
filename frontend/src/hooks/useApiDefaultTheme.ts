import { useCallback, useMemo } from 'react';
import { api } from '@/api/client';
import type { DefaultThemeStore } from '@/store/defaultTheme';
import { useApiSetting } from './useApiSetting';

const loadDefaultTheme = async (signal: AbortSignal) => (await api.themeSettings(signal)).default_theme;

export function useApiDefaultTheme(): DefaultThemeStore {
  const [defaultTheme, changed] = useApiSetting(loadDefaultTheme);

  const saveDefaultTheme = useCallback(
    async (name: string) => changed((await api.changeThemeSettings({ default_theme: name })).default_theme),
    [changed],
  );

  return useMemo(() => ({ defaultTheme, saveDefaultTheme }), [defaultTheme, saveDefaultTheme]);
}
