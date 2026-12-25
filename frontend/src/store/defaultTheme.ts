import { createSlice } from './createSlice';
import type { SavedSetting } from './savedSetting';

export interface DefaultThemeStore {
  defaultTheme: SavedSetting<string | null>;
  saveDefaultTheme: (name: string) => Promise<void>;
}

export const [useDefaultThemeStore, provideDefaultTheme] = createSlice<DefaultThemeStore>('default theme');
