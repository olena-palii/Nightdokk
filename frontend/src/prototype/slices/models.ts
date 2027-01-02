import { useMemo, useState } from 'react';
import { INITIAL_MODELS } from '@/mocks/models';
import type { ModelsStore } from '@/store/models';

export function useMockModels(): ModelsStore {
  const [settings, change] = useState(INITIAL_MODELS);
  return useMemo(() => ({ settings, change }), [settings]);
}
