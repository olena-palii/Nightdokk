import { createSlice } from './createSlice';

export interface CapturedThought {
  id: string;
  text: string;
  created_at: string;
}

export interface CapturedInboxStore {
  items: readonly CapturedThought[] | null;
  problem: string | null;
  retry: () => void;
  capture: (text: string) => Promise<void>;
  dismiss: (id: string) => Promise<void>;
}

export const [useCapturedInboxStore, provideCapturedInbox] = createSlice<CapturedInboxStore>('captured inbox');
