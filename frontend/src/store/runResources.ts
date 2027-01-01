import type { RunLoad } from '@/domain/runLoad';
import { createSlice } from './createSlice';

export interface RunResourcesStore {
  load: RunLoad | null;
}

export const [useRunResourcesStore, provideRunResources] = createSlice<RunResourcesStore>('run resources');
