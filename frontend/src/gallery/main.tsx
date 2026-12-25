import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/index.css';
import { startAppearance } from '@/features/appearance/appearance';
import { startVisibleArea } from '@/ui/visibleArea';
import { Gallery } from './Gallery';

startAppearance();
startVisibleArea();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <Gallery />
  </StrictMode>,
);
