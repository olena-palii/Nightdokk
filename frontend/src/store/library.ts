import { createSlice } from './createSlice';

export interface LibraryStore {
  definitionScopes: Readonly<Record<string, readonly string[]>>;
  agentSkills: Readonly<Record<string, readonly string[]>>;
}

export const [useLibraryStore, provideLibrary] = createSlice<LibraryStore>('library');
