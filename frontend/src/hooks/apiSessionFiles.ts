import { api } from '@/api/client';
import type { SessionFilesStore } from '@/store/sessionFiles';

export const API_SESSION_FILES: SessionFilesStore = {
  readPath: async (sessionId) => (await api.sessionFiles(sessionId)).path,
};
