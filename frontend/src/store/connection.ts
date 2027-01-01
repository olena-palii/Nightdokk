import { createOptionalSlice } from './createSlice';

export interface ConnectionStore {
  silentSince: number | null;
}

const [useConnectionStore, provideConnection] = createOptionalSlice<ConnectionStore>();

export { provideConnection };

export const useSilentSince = () => useConnectionStore()?.silentSince ?? null;

export const useIsSilent = () => useSilentSince() !== null;
