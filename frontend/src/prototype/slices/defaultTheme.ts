import { keptDefaultDesign } from '@/features/appearance/design';
import type { DefaultThemeStore } from '@/store/defaultTheme';
import { useMockSetting } from './mockSetting';

export function useMockDefaultTheme(): { store: DefaultThemeStore } {
  const [defaultTheme, saveDefaultTheme] = useMockSetting(keptDefaultDesign);
  return { store: { defaultTheme, saveDefaultTheme } };
}
