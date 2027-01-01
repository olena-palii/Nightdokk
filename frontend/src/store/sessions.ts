import type { ListedSession } from '@/domain/listedSessions';
import type { Connection } from '@/domain/orchestratorRuns';
import { createSlice } from './createSlice';

export interface ArchiveWarnings {
  stopsAgent: boolean;
  uncommittedChanges: boolean | null;
}

export interface SessionsStore {
  connection: Connection;
  answered: boolean;
  sessions: readonly ListedSession[];
  answer: (sessionId: string, question: number, text: string) => Promise<void>;
  previewArchive: (sessionId: string) => Promise<ArchiveWarnings>;
  archive: (sessionId: string) => Promise<void>;
}

export const [useSessionsStore, provideSessions] = createSlice<SessionsStore>('sessions');
