import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import '@/index.css';
import { startAppearance } from '@/features/appearance/appearance';
import { PrototypeApp } from './PrototypeShell';

startAppearance();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <PrototypeApp />
  </StrictMode>,
);
