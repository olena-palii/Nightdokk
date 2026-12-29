import type { InboxConversion, InboxItem, InboxTarget } from '@/domain/types';
import { createSlice } from './createSlice';

export interface InboxStore {
  inbox: InboxItem[];
  captureToInbox: (text: string, images?: readonly File[]) => void;
  setInboxProject: (id: string, projectId: string | null) => void;
  dismissInboxItem: (id: string) => void;
  convertInboxItem: (id: string, target: InboxTarget) => void;
  lastInboxConversion: InboxConversion | null;
  clearInboxConversion: () => void;
  undoInboxIdea: () => void;
}

export const [useInboxStore, provideInbox] = createSlice<InboxStore>('inbox');
