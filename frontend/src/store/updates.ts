import type { FollowedVersion } from '@/domain/updates';
import { createSlice } from './createSlice';

export interface UpdatesStore extends FollowedVersion {
  install: () => Promise<void>;
}

export const [useUpdatesStore, provideUpdates] = createSlice<UpdatesStore>('updates');
