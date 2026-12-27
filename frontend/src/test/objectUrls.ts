import { vi } from 'vitest';

export function stubObjectUrls() {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = () => 'blob:test';
      static override revokeObjectURL = () => undefined;
    },
  );
}
