import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
import { startAppearance } from '@/features/appearance/appearance';
import { forgetOldUnsent } from '@/features/unsent-text/unsentText';
import { startVisibleArea } from '@/ui/visibleArea';
import './index.css';

startAppearance();
startVisibleArea();
forgetOldUnsent();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
