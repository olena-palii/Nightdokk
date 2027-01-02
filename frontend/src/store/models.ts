import type { ModelSettings } from '@/domain/models';
import { createSlice } from './createSlice';

export interface ModelsStore {
  settings: ModelSettings;
  change: (next: ModelSettings) => void;
}

export const [useModelsStore, provideModels] = createSlice<ModelsStore>('models');
