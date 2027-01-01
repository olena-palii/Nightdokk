import { createSlice } from './createSlice';

export interface SessionFilesStore {
  readPath: (sessionId: string) => Promise<string | null>;
}

export const [useSessionFilesStore, provideSessionFiles] = createSlice<SessionFilesStore>('session files');
