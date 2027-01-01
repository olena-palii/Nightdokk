import { createSlice } from './createSlice';

export interface SessionFilesStore {
  watchPath: (sessionId: string, onPath: (path: string | null) => void, onProblem: (problem: unknown) => void) => () => void;
}

export const [useSessionFilesStore, provideSessionFiles] = createSlice<SessionFilesStore>('session files');
